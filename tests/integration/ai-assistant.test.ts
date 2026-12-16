import { randomUUID } from "node:crypto";
import { PrismaClient, type Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { ApprovalView, InventoryValuationView, OrderDetailView, OrdersView, PaymentsView, ProfitView, SalesView, StockView, ToolResult } from "@/lib/ai/types";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import type { Actor } from "@/lib/permissions";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";
import type { CurrentUser } from "@/server/auth/session";
import { decideAction } from "@/server/ai/approvals";
import { buildContext, createConversation, deleteConversation, getOwnConversation, saveMessage } from "@/server/ai/conversations";
import { executeTool, toolsForUser, type ToolContext } from "@/server/ai/registry";
import { AI_TOOLS, findTool } from "@/server/ai/tools";
import { toSalesData } from "@/server/ai/tools/sales";
import { markCodPaid, placeOrder, updateOrderStatus } from "@/server/services/orders";
import { salesSummary } from "@/server/services/reports";
import { checkoutInput, createActor, createProduct, fillCart, guestOwner, resetDatabase, seedBasics, SETTINGS, stockOf } from "./helpers";

const db = new PrismaClient();
afterAll(() => db.$disconnect());

const TZ = "Asia/Dhaka";

function asUser(actor: Actor): CurrentUser {
  return { ...actor, emailVerified: true, image: null };
}

function ctxFor(actor: Actor, overrides: Partial<ToolContext> = {}): ToolContext {
  return { db, user: asUser(actor), settings: DEFAULT_SETTINGS, timeZone: TZ, now: new Date(), conversationId: null, executionId: null, ...overrides };
}

async function call<T>(actor: Actor, name: string, input: unknown = {}, overrides: Partial<ToolContext> = {}): Promise<ToolResult<T>> {
  const tool = findTool(name);
  if (!tool) throw new Error(`no tool ${name}`);
  return (await executeTool(tool, input, ctxFor(actor, overrides), randomUUID())) as ToolResult<T>;
}

function data<T>(result: ToolResult<T>): T {
  if (!result.ok) throw new Error(`tool failed: ${result.error}`);
  return result.data;
}

async function placeCod(variantId: string, quantity: number, phone = "01712345678") {
  const owner = guestOwner();
  await fillCart(db, owner, [{ variantId, quantity }]);
  const { order } = await placeOrder(db, checkoutInput({ phone }), { userId: null, owner, settings: SETTINGS, onlinePaymentAvailable: false });
  return order;
}

async function placeOnline(variantId: string, quantity: number) {
  const owner = guestOwner();
  await fillCart(db, owner, [{ variantId, quantity }]);
  const { order } = await placeOrder(db, checkoutInput({ paymentMethod: "SSLCOMMERZ", email: "buyer@test.local" }), { userId: null, owner, settings: SETTINGS, onlinePaymentAvailable: true });
  return order;
}

async function deliver(actor: Actor, orderId: string) {
  for (const status of ["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED"] as const) {
    await updateOrderStatus(db, actor, orderId, { status });
  }
}

describe("AKR AI tool registry and permissions", () => {
  beforeEach(() => resetDatabase(db));

  const names = (role: Role) => toolsForUser(AI_TOOLS, { role }).map((t) => t.name);

  it("offers each role only the tools its admin permissions allow", () => {
    expect(names("CUSTOMER")).toEqual([]);
    const im = names("INVENTORY_MANAGER");
    expect(im).toContain("getStockBalance");
    expect(im).toContain("getPendingOrders");
    expect(im).toContain("requestStockAdjustment");
    expect(im).not.toContain("getTodaySales");
    expect(im).not.toContain("requestOrderConfirmation");
    expect(im).not.toContain("getProfitAndLoss");
    const sm = names("STORE_MANAGER");
    expect(sm).toContain("requestOrderConfirmation");
    expect(sm).toContain("getSalesReport");
    expect(sm).not.toContain("requestStockAdjustment");
    expect(sm).not.toContain("getProfitAndLoss");
    expect(names("ADMIN")).toHaveLength(AI_TOOLS.length);
  });

  it("denies and logs a tool call the user's role doesn't allow, even if the model asks for it", async () => {
    const im = await createActor(db, "INVENTORY_MANAGER");
    const result = await call(im, "getTodaySales");
    expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
    const log = await db.aiToolExecution.findFirstOrThrow({ where: { toolName: "getTodaySales" } });
    expect(log.status).toBe("DENIED");
    expect(log.userId).toBe(im.id);
  });

  it("rejects invalid input and logs successful calls with output and duration", async () => {
    const admin = await createActor(db, "ADMIN");
    expect(await call(admin, "getOrdersByStatus", { status: "SHIPPING" })).toMatchObject({ ok: false, code: "INVALID" });
    expect(await call(admin, "getPendingOrders", { limit: 500 })).toMatchObject({ ok: false, code: "INVALID" });
    data(await call(admin, "getPendingOrders", {}));
    const ok = await db.aiToolExecution.findFirstOrThrow({ where: { toolName: "getPendingOrders", status: "SUCCEEDED" } });
    expect(ok.output).toMatchObject({ view: "orders" });
    expect(ok.durationMs).not.toBeNull();
    expect(await db.aiToolExecution.count({ where: { status: "DENIED" } })).toBe(2);
  });
});

describe("AKR AI order tools", () => {
  beforeEach(() => resetDatabase(db));

  async function setup() {
    const admin = await createActor(db, "ADMIN");
    const { child } = await seedBasics(db);
    const { variant } = await createProduct(db, { categoryId: child.id, price: 1000, stock: 50 });
    const pending = await placeCod(variant.id, 1, "01711110001");
    const confirmed = await placeCod(variant.id, 2, "01711110002");
    await updateOrderStatus(db, admin, confirmed.id, { status: "CONFIRMED" });
    const cancelled = await placeCod(variant.id, 1, "01711110003");
    await updateOrderStatus(db, admin, cancelled.id, { status: "CANCELLED", note: "test" });
    const online = await placeOnline(variant.id, 1);
    return { admin, variant, pending, confirmed, cancelled, online };
  }

  it("lists pending, unprocessed, cancelled, today's and awaiting-payment orders from real data", async () => {
    const { admin, pending, confirmed, cancelled, online } = await setup();
    const numbers = (v: OrdersView) => v.rows.map((r) => r.orderNumber).sort();

    expect(numbers(data<OrdersView>(await call(admin, "getPendingOrders")))).toEqual([pending.orderNumber, online.orderNumber].sort());
    expect(numbers(data<OrdersView>(await call(admin, "getUnprocessedOrders")))).toEqual([pending.orderNumber, confirmed.orderNumber, online.orderNumber].sort());
    expect(numbers(data<OrdersView>(await call(admin, "getOrdersByStatus", { status: "CANCELLED" })))).toEqual([cancelled.orderNumber]);
    expect(data<OrdersView>(await call(admin, "getTodayOrders")).total).toBe(4);
    expect(data<OrdersView>(await call(admin, "getYesterdayOrders")).total).toBe(0);
    const awaiting = data<OrdersView>(await call(admin, "getOrdersAwaitingPayment"));
    expect(numbers(awaiting)).toEqual([pending.orderNumber, confirmed.orderNumber, online.orderNumber].sort());
    expect(numbers(data<OrdersView>(await call(admin, "getOrdersAwaitingPayment", { paymentMethod: "SSLCOMMERZ" })))).toEqual([online.orderNumber]);
  });

  it("searches by customer phone, finds orders by full or partial number, and masks contact details", async () => {
    const { admin, confirmed } = await setup();
    const found = data<OrdersView>(await call(admin, "searchOrdersByCustomer", { query: "10002" }));
    expect(found.rows.map((r) => r.orderNumber)).toEqual([confirmed.orderNumber]);
    expect(found.rows[0]!.customerPhone).not.toContain("1711110002");

    const exact = data<OrderDetailView>(await call(admin, "getOrderDetails", { orderNumber: confirmed.orderNumber }));
    expect(exact.view).toBe("orderDetail");
    expect(exact.order.status).toBe("CONFIRMED");
    expect(exact.order.items).toHaveLength(1);
    expect(exact.order.total).toBe(2000 + 70);
    expect(exact.order.history.map((h) => h.to)).toEqual(["PENDING", "CONFIRMED"]);

    const partial = data<OrderDetailView>(await call(admin, "getOrderDetails", { orderNumber: `#${confirmed.orderNumber.slice(-5).toLowerCase()}` }));
    expect(partial.order.orderNumber).toBe(confirmed.orderNumber);
    expect(await call(admin, "getOrderDetails", { orderNumber: "AKR000000-ZZZZZ" })).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("counts orders by status", async () => {
    const { admin } = await setup();
    const counts = data<{ counts: { status: string; count: number }[]; total: number }>(await call(admin, "countOrdersByStatus"));
    const by = Object.fromEntries(counts.counts.map((c) => [c.status, c.count]));
    expect(by).toMatchObject({ PENDING: 2, CONFIRMED: 1, CANCELLED: 1, SHIPPED: 0 });
    expect(counts.total).toBe(4);
  });
});

describe("AKR AI order actions: confirmation workflow", () => {
  beforeEach(() => resetDatabase(db));

  async function setup() {
    const admin = await createActor(db, "ADMIN");
    const manager = await createActor(db, "STORE_MANAGER");
    const { child } = await seedBasics(db);
    const { variant } = await createProduct(db, { categoryId: child.id, price: 1000, stock: 20 });
    const order = await placeCod(variant.id, 3);
    return { admin, manager, variant, order };
  }

  it("creates a pending request without changing the order, then executes only on approval and audits it", async () => {
    const { manager, order } = await setup();
    const view = data<ApprovalView>(await call(manager, "requestOrderConfirmation", { orderNumber: order.orderNumber }));
    expect(view).toMatchObject({ view: "approval", status: "PENDING", actionType: "order.confirm", reused: false });
    expect(view.details.find((d) => d.label === "Status change")?.value).toBe("PENDING → CONFIRMED");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING");

    // Asking again doesn't create a duplicate request.
    const again = data<ApprovalView>(await call(manager, "requestOrderConfirmation", { orderNumber: order.orderNumber }));
    expect(again).toMatchObject({ approvalId: view.approvalId, reused: true });
    expect(await db.aiActionApproval.count()).toBe(1);

    const result = await decideAction(db, asUser(manager), view.approvalId, "approve", null);
    expect(result.status).toBe("EXECUTED");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("CONFIRMED");

    const approval = await db.aiActionApproval.findUniqueOrThrow({ where: { id: view.approvalId } });
    expect(approval).toMatchObject({ status: "EXECUTED", decidedById: manager.id });
    expect(approval.result).toMatchObject({ previousState: { status: "PENDING" }, newState: { status: "CONFIRMED" } });
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "ai.action.execute" } });
    expect(audit).toMatchObject({ actorId: manager.id, entityType: "Order", entityId: order.id });
    expect(audit.metadata).toMatchObject({ approvalId: view.approvalId, actionType: "order.confirm", toolName: "requestOrderConfirmation", previousState: { status: "PENDING" }, newState: { status: "CONFIRMED" } });
    expect(await db.auditLog.count({ where: { action: "order.status", entityId: order.id } })).toBe(1);

    // Replaying the approval can never run it twice.
    await expect(decideAction(db, asUser(manager), view.approvalId, "approve", null)).rejects.toBeInstanceOf(ConflictError);
    expect(await db.orderStatusHistory.count({ where: { orderId: order.id, toStatus: "CONFIRMED" } })).toBe(1);
  });

  it("refuses to confirm an order that is already confirmed or cancelled, or an unpaid online order", async () => {
    const { admin, manager, variant, order } = await setup();
    await updateOrderStatus(db, admin, order.id, { status: "CONFIRMED" });
    expect(await call(manager, "requestOrderConfirmation", { orderNumber: order.orderNumber })).toMatchObject({ ok: false, code: "CONFLICT" });

    const cancelled = await placeCod(variant.id, 1);
    await updateOrderStatus(db, admin, cancelled.id, { status: "CANCELLED", note: "x" });
    expect(await call(manager, "requestOrderConfirmation", { orderNumber: cancelled.orderNumber })).toMatchObject({ ok: false, code: "CONFLICT" });

    const online = await placeOnline(variant.id, 1);
    const refused = await call(manager, "requestOrderConfirmation", { orderNumber: online.orderNumber });
    expect(refused).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(!refused.ok && refused.error).toMatch(/hasn't been paid/);
    expect(await call(manager, "requestOrderStatusUpdate", { orderNumber: order.orderNumber, status: "DELIVERED" })).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(await db.aiActionApproval.count()).toBe(0);
  });

  it("blocks approval by users without the action's permission, customers, and expired requests", async () => {
    const { manager, order } = await setup();
    const inventoryManager = await createActor(db, "INVENTORY_MANAGER");
    const customer = await createActor(db, "CUSTOMER");
    const view = data<ApprovalView>(await call(manager, "requestOrderConfirmation", { orderNumber: order.orderNumber }));

    await expect(decideAction(db, asUser(inventoryManager), view.approvalId, "approve", null)).rejects.toSatisfy((e) => e instanceof NotFoundError || e instanceof ForbiddenError);
    await expect(decideAction(db, asUser(customer), view.approvalId, "approve", null)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await call(inventoryManager, "requestOrderConfirmation", { orderNumber: order.orderNumber })).toMatchObject({ ok: false, code: "FORBIDDEN" });

    await db.aiActionApproval.update({ where: { id: view.approvalId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(decideAction(db, asUser(manager), view.approvalId, "approve", null)).rejects.toBeInstanceOf(ConflictError);
    expect((await db.aiActionApproval.findUniqueOrThrow({ where: { id: view.approvalId } })).status).toBe("EXPIRED");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING");
  });

  it("executes exactly once when approved concurrently", async () => {
    const { manager, admin, order } = await setup();
    const view = data<ApprovalView>(await call(manager, "requestOrderConfirmation", { orderNumber: order.orderNumber }));
    const results = await Promise.allSettled([
      decideAction(db, asUser(manager), view.approvalId, "approve", null),
      decideAction(db, asUser(admin), view.approvalId, "approve", null),
      decideAction(db, asUser(manager), view.approvalId, "approve", null),
    ]);
    expect(results.filter((r) => r.status === "fulfilled" && r.value.status === "EXECUTED")).toHaveLength(1);
    expect(await db.orderStatusHistory.count({ where: { orderId: order.id, toStatus: "CONFIRMED" } })).toBe(1);
  });

  it("fails safely when the order changed after the request was made", async () => {
    const { admin, manager, order } = await setup();
    await updateOrderStatus(db, admin, order.id, { status: "CONFIRMED" });
    const view = data<ApprovalView>(await call(manager, "requestOrderProcessing", { orderNumber: order.orderNumber }));
    await updateOrderStatus(db, admin, order.id, { status: "CANCELLED", note: "changed meanwhile" });
    const result = await decideAction(db, asUser(manager), view.approvalId, "approve", null);
    expect(result.status).toBe("FAILED");
    expect(result.message).toMatch(/now CANCELLED/);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("CANCELLED");
    expect(await db.auditLog.count({ where: { action: "ai.action.fail" } })).toBe(1);
  });

  it("rejects without changes, and cancels through the existing service (stock returned)", async () => {
    const { manager, variant, order } = await setup();
    expect(await stockOf(db, variant.id)).toBe(17);
    const confirm = data<ApprovalView>(await call(manager, "requestOrderConfirmation", { orderNumber: order.orderNumber }));
    expect((await decideAction(db, asUser(manager), confirm.approvalId, "reject", "not now")).status).toBe("REJECTED");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING");

    const cancel = data<ApprovalView>(await call(manager, "requestOrderCancellation", { orderNumber: order.orderNumber, reason: "Customer asked to cancel" }));
    expect((await decideAction(db, asUser(manager), cancel.approvalId, "approve", null)).status).toBe("EXECUTED");
    const after = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.status).toBe("CANCELLED");
    expect(after.cancelReason).toBe("Customer asked to cancel");
    expect(await stockOf(db, variant.id)).toBe(20);
  });
});

describe("AKR AI inventory tools and stock adjustments", () => {
  beforeEach(() => resetDatabase(db));

  it("reports available, committed and on-hand stock, low/out lists, history and valuation", async () => {
    const admin = await createActor(db, "ADMIN");
    const manager = await createActor(db, "STORE_MANAGER");
    const { child } = await seedBasics(db);
    const { variant, product } = await createProduct(db, { categoryId: child.id, price: 1000, stock: 10, sku: "BAG-1" });
    await createProduct(db, { categoryId: child.id, price: 500, stock: 3, sku: "BAG-LOW" });
    await createProduct(db, { categoryId: child.id, price: 800, stock: 0, sku: "BAG-OUT" });
    await placeCod(variant.id, 2);

    const balance = data<StockView>(await call(admin, "getStockBalance", { search: "BAG-1" }));
    expect(balance.rows[0]).toMatchObject({ sku: "BAG-1", available: 8, committed: 2, onHand: 10, reorderLevel: 5, state: "in", location: "Main stock" });
    expect(data<StockView>(await call(admin, "getLowStockProducts")).rows.map((r) => r.sku)).toEqual(["BAG-LOW"]);
    expect(data<StockView>(await call(admin, "getOutOfStockProducts")).rows.map((r) => r.sku)).toEqual(["BAG-OUT"]);
    const history = data<{ rows: { type: string; change: number }[] }>(await call(admin, "getStockHistory", { search: "BAG-1" }));
    expect(history.rows[0]).toMatchObject({ type: "ORDER_PLACED", change: -2 });

    const valuation = data<InventoryValuationView>(await call(admin, "getInventoryValuation"));
    expect(valuation).toMatchObject({ skuCount: 3, totalUnits: 11, retailValue: 8 * 1000 + 3 * 500, committedUnits: 2, costValue: 8 * 600 + 3 * 300 });
    expect(data<InventoryValuationView>(await call(manager, "getInventoryValuation")).costValue).toBeNull();

    const fast = data<StockView>(await call(admin, "getFastMovingProducts"));
    expect(fast.rows[0]).toMatchObject({ sku: "BAG-1", unitsSold: 2 });
    const restock = data<StockView>(await call(admin, "getRestockRecommendations"));
    expect(restock.rows.map((r) => r.sku)).toEqual(expect.arrayContaining(["BAG-LOW", "BAG-OUT"]));
    expect(restock.rows.find((r) => r.sku === "BAG-OUT")?.suggestedReorder).toBe(10);
    expect(product.id).toBeTruthy();
  });

  it("adjusts stock only after approval, through the existing adjustment service", async () => {
    const inventoryManager = await createActor(db, "INVENTORY_MANAGER");
    const { child } = await seedBasics(db);
    const { variant } = await createProduct(db, { categoryId: child.id, price: 1000, stock: 4, sku: "TOTE-9" });

    expect(await call(inventoryManager, "requestStockAdjustment", { sku: "TOTE-9", change: "remove", quantity: 9, reason: "damaged" })).toMatchObject({ ok: false, code: "CONFLICT" });
    const view = data<ApprovalView>(await call(inventoryManager, "requestStockAdjustment", { sku: "tote-9", change: "add", quantity: 20, reason: "Goods received" }));
    expect(await stockOf(db, variant.id)).toBe(4);
    expect((await decideAction(db, asUser(inventoryManager), view.approvalId, "approve", null)).status).toBe("EXECUTED");
    expect(await stockOf(db, variant.id)).toBe(24);
    const movement = await db.inventoryMovement.findFirstOrThrow({ where: { variantId: variant.id, type: "MANUAL_ADJUSTMENT" } });
    expect(movement).toMatchObject({ quantityBefore: 4, quantityAfter: 24, actorId: inventoryManager.id });
    expect(movement.reason).toContain("via AKR AI");

    // Stock changed after the request: the approval fails instead of applying a stale change.
    const stale = data<ApprovalView>(await call(inventoryManager, "requestStockAdjustment", { sku: "TOTE-9", change: "set", quantity: 30, reason: "Stock count" }));
    await db.inventory.update({ where: { variantId: variant.id }, data: { quantity: 22 } });
    expect((await decideAction(db, asUser(inventoryManager), stale.approvalId, "approve", null)).status).toBe("FAILED");
    expect(await stockOf(db, variant.id)).toBe(22);
  });
});

describe("AKR AI sales and financial tools", () => {
  beforeEach(() => resetDatabase(db));

  it("uses the dashboard's own sales definitions and reports profit only from recorded costs", async () => {
    const admin = await createActor(db, "ADMIN");
    const im = await createActor(db, "INVENTORY_MANAGER");
    const { child } = await seedBasics(db);
    const { variant } = await createProduct(db, { categoryId: child.id, price: 1000, stock: 50 });
    const delivered = await placeCod(variant.id, 2); // 2000 + 70 delivery
    await placeCod(variant.id, 1); // stays pending (outstanding COD)
    await deliver(admin, delivered.id);
    await markCodPaid(db, admin, delivered.id);

    const today = data<SalesView>(await call(admin, "getTodaySales"));
    const now = new Date();
    const expected = await salesSummary(db, new Date(now.getTime() - 86_400_000 * 2), new Date(now.getTime() + 86_400_000));
    expect(today.summary).toEqual(toSalesData(expected));
    expect(today.summary).toMatchObject({ grossSales: 3140, ordersPlaced: 2, completedSales: 2070, netSales: 2070 });

    const payments = data<PaymentsView>(await call(admin, "getPaymentSummary", { period: "today" }));
    expect(payments).toMatchObject({ collectedTotal: 2070, outstandingTotal: 1070, outstandingOrders: 1, refunds: 0 });

    const pnl = data<ProfitView>(await call(admin, "getProfitAndLoss", { period: "today" }));
    const line = (key: string) => pnl.lines.find((l) => l.key === key)?.value;
    expect(line("orderValue")).toBe(3140);
    expect(line("productRevenue")).toBe(2000);
    expect(line("productCost")).toBe(1200);
    expect(line("grossProfit")).toBe(800);
    expect(line("deliveryFees")).toBe(70);
    expect(line("operatingExpenses")).toBeNull();
    expect(line("netProfit")).toBeNull();

    // A sold line with no recorded cost: gross profit is not reported rather than guessed.
    await db.orderItem.updateMany({ where: { orderId: delivered.id }, data: { costPriceSnapshot: null } });
    const incomplete = data<ProfitView>(await call(admin, "getProfitAndLoss", { period: "today" }));
    expect(incomplete.available.grossProfit).toBe(false);
    expect(incomplete.lines.find((l) => l.key === "grossProfit")?.value).toBeNull();

    // Sales and profit stay hidden from roles without those permissions.
    expect(await call(im, "getProfitAndLoss", { period: "today" })).toMatchObject({ ok: false, code: "FORBIDDEN" });
    const summary = data<{ today: unknown; purchases: { available: boolean } }>(await call(im, "getBusinessSummary"));
    expect(summary.today).toBeNull();
    expect(summary.purchases.available).toBe(false);
  });

  it("breaks sales down by category and customer, and compares periods", async () => {
    const admin = await createActor(db, "ADMIN");
    const { child } = await seedBasics(db);
    const { variant } = await createProduct(db, { categoryId: child.id, price: 1000, stock: 50 });
    await placeCod(variant.id, 3, "01799990001");
    const categories = data<{ rows: { category: string; units: number; revenue: number }[] }>(await call(admin, "getSalesByCategory", { period: "today" }));
    expect(categories.rows[0]).toMatchObject({ category: "Smartwatches", units: 3, revenue: 3000 });
    const customers = data<{ rows: { phone: string; spent: number }[] }>(await call(admin, "getTopCustomers", { period: "today" }));
    expect(customers.rows[0]!.spent).toBe(3070);
    expect(customers.rows[0]!.phone).not.toBe("01799990001");
    const comparison = data<{ changes: { metric: string; current: number }[] }>(await call(admin, "compareSalesPeriods", { period: "last7Days" }));
    expect(comparison.changes.find((c) => c.metric === "Gross sales")?.current).toBe(3070);
  });
});

describe("AKR AI conversations", () => {
  beforeEach(() => resetDatabase(db));

  it("keeps conversations private to their owner and keeps tool logs after deletion", async () => {
    const owner = await createActor(db, "STORE_MANAGER");
    const other = await createActor(db, "ADMIN");
    const conversation = await createConversation(db, owner.id, "Show pending orders");
    await saveMessage(db, { conversationId: conversation.id, role: "USER", parts: [{ type: "text", text: "Show pending orders" }] });
    await call(owner, "getPendingOrders", {}, { conversationId: conversation.id });

    await expect(getOwnConversation(db, other.id, conversation.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteConversation(db, asUser(other), conversation.id)).rejects.toBeInstanceOf(NotFoundError);

    await deleteConversation(db, asUser(owner), conversation.id);
    expect(await db.aiMessage.count()).toBe(0);
    const log = await db.aiToolExecution.findFirstOrThrow({ where: { toolName: "getPendingOrders" } });
    expect(log.conversationId).toBeNull();
    expect(await db.auditLog.count({ where: { action: "ai.conversation.delete", actorId: owner.id } })).toBe(1);
  });

  it("starts the model context at a user message and trims old tool results", () => {
    const tool = { type: "tool-getPendingOrders", toolCallId: "c1", state: "output-available", input: {}, output: { ok: true, data: { rows: [1, 2, 3] } } };
    const messages = [
      { id: "a0", role: "assistant" as const, parts: [{ type: "text" as const, text: "orphan" }] },
      { id: "u1", role: "user" as const, parts: [{ type: "text" as const, text: "q1" }] },
      { id: "a1", role: "assistant" as const, parts: [tool] },
      { id: "u2", role: "user" as const, parts: [{ type: "text" as const, text: "q2" }] },
      { id: "a2", role: "assistant" as const, parts: [tool] },
    ] as Parameters<typeof buildContext>[0];
    const context = buildContext(messages, 2);
    expect(context[0]!.id).toBe("u1");
    expect(JSON.stringify(context[1]!.parts)).toContain("omitted");
    expect(JSON.stringify(context[3]!.parts)).toContain("[1,2,3]");
  });
});
