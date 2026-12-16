import "server-only";
import type { OrderStatus } from "@prisma/client";
import { z } from "zod";
import type { ApprovalView } from "@/lib/ai/types";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { canStaffTransition, STAFF_TRANSITIONS } from "@/lib/order-status";
import { requestAction, type ActionType } from "../approvals";
import { contactPhone, dateTimeLabel, decimalTaka, untrusted } from "../format";
import { defineTool, type ToolContext } from "../registry";
import { findOrderByNumber } from "./orders";

/**
 * Tools that REQUEST a change. They check the existing business rules up front, take a snapshot
 * of the current state and create a pending approval; the change itself runs only after a person
 * approves it (see approvals.ts), through the existing order and inventory services.
 */

const taka = (amount: number) => `৳${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const ORDER_TARGETS = ["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED", "RETURNED"] as const;

async function loadOrderForAction(ctx: ToolContext, orderNumber: string) {
  const found = await findOrderByNumber(ctx, orderNumber);
  if ("matches" in found) {
    throw new ValidationError(`Several orders match: ${found.matches.map((m) => m.orderNumber).join(", ")}. Which one do you mean?`);
  }
  const order = await ctx.db.order.findUnique({
    where: { id: found.id },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      paymentMethod: true,
      total: true,
      paidAmount: true,
      customerName: true,
      customerPhone: true,
      createdAt: true,
      paymentDueBy: true,
      items: { select: { quantity: true, returnedQuantity: true } },
    },
  });
  if (!order) throw new NotFoundError("Order not found.");
  return order;
}

type ActionOrder = Awaited<ReturnType<typeof loadOrderForAction>>;

function orderDetails(ctx: ToolContext, order: ActionOrder, toStatus: string, extra: { label: string; value: string }[] = []) {
  const units = order.items.reduce((sum, i) => sum + i.quantity, 0);
  return [
    { label: "Order", value: order.orderNumber },
    { label: "Customer", value: `${untrusted(order.customerName, 60)} · ${contactPhone(order.customerPhone, ctx.settings.ai.maskCustomerContacts)}` },
    { label: "Placed", value: dateTimeLabel(order.createdAt, ctx.timeZone) },
    { label: "Total", value: taka(decimalTaka(order.total)) },
    { label: "Payment", value: `${order.paymentMethod === "COD" ? "Cash on delivery" : "Online (SSLCommerz)"} · ${order.paymentStatus}` },
    { label: "Items", value: `${order.items.length} line(s), ${units} unit(s)` },
    { label: "Status change", value: `${order.status} → ${toStatus}` },
    ...extra,
  ];
}

/** Rules shared by every order status request (existing state machine + online-payment rule). */
function assertOrderTransition(order: ActionOrder, toStatus: OrderStatus) {
  if (order.status === toStatus) {
    throw new ConflictError(`Order ${order.orderNumber} is already ${toStatus}. Nothing to do.`);
  }
  if (order.status === "CANCELLED") throw new ConflictError(`Order ${order.orderNumber} is cancelled and cannot be changed.`);
  if (!canStaffTransition(order.status, toStatus)) {
    const allowed = STAFF_TRANSITIONS[order.status];
    throw new ConflictError(
      `Order ${order.orderNumber} is ${order.status}; it can't move to ${toStatus}. ${allowed.length ? `Allowed next: ${allowed.join(", ")}.` : "It has reached a final status."}`,
    );
  }
  const unpaidOnline = order.paymentMethod === "SSLCOMMERZ" && order.paymentStatus !== "PAID";
  if (unpaidOnline && (toStatus === "CONFIRMED" || toStatus === "PROCESSING" || toStatus === "SHIPPED")) {
    throw new ConflictError(
      `Order ${order.orderNumber} is an online-payment order that hasn't been paid yet. It confirms automatically once the payment is verified, and is cancelled automatically if it stays unpaid${order.paymentDueBy ? " after the payment window" : ""}.`,
    );
  }
}

async function requestOrderChange(
  ctx: ToolContext,
  order: ActionOrder,
  actionType: ActionType,
  toStatus: OrderStatus,
  options: { title: string; summary: string; note?: string | null; reason?: string | null; courierName?: string | null; trackingNumber?: string | null; warnings?: string[]; extra?: { label: string; value: string }[] },
): Promise<ApprovalView> {
  return requestAction(ctx, {
    actionType,
    entityId: order.id,
    input: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      toStatus,
      note: options.note ? untrusted(options.note, 500) : null,
      reason: options.reason ? untrusted(options.reason, 500) : null,
      courierName: options.courierName ? untrusted(options.courierName, 100) : null,
      trackingNumber: options.trackingNumber ? untrusted(options.trackingNumber, 100) : null,
    },
    snapshot: { status: order.status, paymentStatus: order.paymentStatus },
    summary: options.summary,
    display: {
      title: options.title,
      entityLabel: order.orderNumber,
      adminUrl: `/admin/orders/${order.id}`,
      details: orderDetails(ctx, order, toStatus, options.extra),
      warnings: options.warnings ?? [],
    },
  });
}

const orderNumberInput = z.string().trim().min(3).max(40).describe("The order number, e.g. AKR261016-7K3QX (a unique part also works)");
const noteInput = z.string().trim().max(300).optional().describe("Optional note for the order history");

export const actionTools = [
  defineTool({
    name: "requestOrderConfirmation",
    group: "actions",
    label: "Request: confirm order",
    description:
      "Prepare confirming a PENDING order (PENDING → CONFIRMED). Checks status and payment first, then shows a confirmation card; the order is confirmed only after the user approves it.",
    permissions: ["order:update"],
    input: z.object({ orderNumber: orderNumberInput, note: noteInput }),
    run: async (input, ctx) => {
      const order = await loadOrderForAction(ctx, input.orderNumber);
      if (order.status === "CONFIRMED") throw new ConflictError(`Order ${order.orderNumber} is already confirmed.`);
      if (order.status !== "PENDING" && order.status !== "CANCELLED") throw new ConflictError(`Order ${order.orderNumber} is already ${order.status}; only pending orders can be confirmed.`);
      assertOrderTransition(order, "CONFIRMED");
      return requestOrderChange(ctx, order, "order.confirm", "CONFIRMED", {
        title: `Confirm order ${order.orderNumber}`,
        summary: `Confirm order ${order.orderNumber} (${taka(decimalTaka(order.total))}).`,
        note: input.note,
        extra: [{ label: "Stock", value: "Already reserved when the order was placed" }],
        warnings: order.paymentMethod === "COD" ? ["Cash will be collected on delivery."] : [],
      });
    },
  }),
  defineTool({
    name: "requestOrderProcessing",
    group: "actions",
    label: "Request: process order",
    description: "Prepare starting processing of a CONFIRMED order (CONFIRMED → PROCESSING). Runs only after the user approves it.",
    permissions: ["order:update"],
    input: z.object({ orderNumber: orderNumberInput, note: noteInput }),
    run: async (input, ctx) => {
      const order = await loadOrderForAction(ctx, input.orderNumber);
      if (order.status === "PENDING") throw new ConflictError(`Order ${order.orderNumber} is still pending; confirm it first.`);
      assertOrderTransition(order, "PROCESSING");
      return requestOrderChange(ctx, order, "order.process", "PROCESSING", {
        title: `Process order ${order.orderNumber}`,
        summary: `Start processing order ${order.orderNumber}.`,
        note: input.note,
      });
    },
  }),
  defineTool({
    name: "requestOrderCancellation",
    group: "actions",
    label: "Request: cancel order",
    description:
      "Prepare cancelling an order that has not shipped (PENDING, CONFIRMED, PROCESSING or PACKED). A reason is required. Stock is returned and any coupon released automatically when it runs. Runs only after the user approves it.",
    permissions: ["order:update"],
    input: z.object({ orderNumber: orderNumberInput, reason: z.string().trim().min(3).max(300).describe("Why the order is cancelled") }),
    run: async (input, ctx) => {
      const order = await loadOrderForAction(ctx, input.orderNumber);
      if (order.status === "CANCELLED") throw new ConflictError(`Order ${order.orderNumber} is already cancelled.`);
      if (order.status === "SHIPPED" || order.status === "DELIVERED" || order.status === "RETURNED") {
        throw new ConflictError(`Order ${order.orderNumber} is ${order.status}; shipped orders can't be cancelled. Use returns instead.`);
      }
      assertOrderTransition(order, "CANCELLED");
      const paid = decimalTaka(order.paidAmount);
      return requestOrderChange(ctx, order, "order.cancel", "CANCELLED", {
        title: `Cancel order ${order.orderNumber}`,
        summary: `Cancel order ${order.orderNumber}: ${untrusted(input.reason, 120)}`,
        reason: input.reason,
        extra: [
          { label: "Reason", value: untrusted(input.reason, 200) ?? "" },
          { label: "Stock", value: "Items go back into stock automatically" },
        ],
        warnings: paid > 0 ? [`The customer has paid ${taka(paid)}. Record the refund separately on the order page (Refunds).`] : [],
      });
    },
  }),
  defineTool({
    name: "requestOrderStatusUpdate",
    group: "actions",
    label: "Request: update order status",
    description:
      "Prepare moving an order to its next status: CONFIRMED, PROCESSING, PACKED, SHIPPED (optionally with courier and tracking number), DELIVERED, or RETURNED (shipped but returned to sender). Only transitions allowed by the store's order workflow. For cancelling use requestOrderCancellation. Runs only after the user approves it.",
    permissions: ["order:update"],
    input: z.object({
      orderNumber: orderNumberInput,
      status: z.enum(ORDER_TARGETS),
      note: noteInput,
      courierName: z.string().trim().max(80).optional(),
      trackingNumber: z.string().trim().max(80).optional(),
    }),
    run: async (input, ctx) => {
      const order = await loadOrderForAction(ctx, input.orderNumber);
      assertOrderTransition(order, input.status);
      const extra = input.status === "SHIPPED" ? [{ label: "Courier", value: [input.courierName, input.trackingNumber].filter(Boolean).join(" · ") || "Not given" }] : [];
      const warnings = input.status === "RETURNED" ? ["Items come back into stock automatically when an order is returned to sender."] : [];
      return requestOrderChange(ctx, order, input.status === "CONFIRMED" ? "order.confirm" : input.status === "PROCESSING" ? "order.process" : "order.updateStatus", input.status, {
        title: `Mark order ${order.orderNumber} as ${input.status}`,
        summary: `Change order ${order.orderNumber} from ${order.status} to ${input.status}.`,
        note: input.note,
        courierName: input.courierName,
        trackingNumber: input.trackingNumber,
        extra,
        warnings,
      });
    },
  }),
  defineTool({
    name: "requestStockAdjustment",
    group: "actions",
    label: "Request: adjust stock",
    description:
      "Prepare a manual stock adjustment for one SKU: add units, remove units, or set an exact count, with a reason (e.g. 'goods received from supplier', 'damaged', 'stock count'). Runs through the store's stock adjustment only after the user approves it.",
    permissions: ["inventory:adjust"],
    input: z.object({
      sku: z.string().trim().min(1).max(100).describe("Exact SKU of the product option"),
      change: z.enum(["add", "remove", "set"]),
      quantity: z.number().int().min(0).max(100_000),
      reason: z.string().trim().min(3).max(250),
    }),
    run: async (input, ctx) => {
      const variant = await ctx.db.productVariant.findFirst({
        where: { sku: { equals: input.sku, mode: "insensitive" } },
        select: { id: true, sku: true, name: true, isDefault: true, product: { select: { name: true, lowStockThreshold: true } }, inventory: { select: { quantity: true, lowStockThreshold: true } } },
      });
      if (!variant) {
        const similar = await ctx.db.productVariant.findMany({ where: { sku: { contains: input.sku, mode: "insensitive" } }, select: { sku: true }, take: 5 });
        throw new NotFoundError(`No SKU “${input.sku}”.${similar.length ? ` Did you mean: ${similar.map((s) => s.sku).join(", ")}?` : " Use getStockBalance to find the SKU."}`);
      }
      if (input.change !== "set" && input.quantity === 0) throw new ValidationError("Give a quantity greater than zero.");
      const current = variant.inventory?.quantity ?? 0;
      const delta = input.change === "add" ? input.quantity : input.change === "remove" ? -input.quantity : input.quantity - current;
      const next = current + delta;
      if (next < 0) throw new ConflictError(`Only ${current} unit(s) of ${variant.sku} are available, so ${input.quantity} can't be removed.`);
      if (delta === 0) throw new ConflictError(`Stock for ${variant.sku} is already ${current}. Nothing to change.`);
      const threshold = variant.inventory?.lowStockThreshold ?? variant.product.lowStockThreshold;
      const name = variant.isDefault || variant.name.toLowerCase() === "default" ? variant.product.name : `${variant.product.name} (${variant.name})`;
      const warnings = [
        ...(Math.abs(delta) >= 100 || (current > 0 && Math.abs(delta) / current > 0.5) ? ["This is a large change. Double-check the quantity."] : []),
        ...(next <= threshold ? [`Stock will be at or below the reorder level (${threshold}).`] : []),
      ];
      return requestAction(ctx, {
        actionType: "inventory.adjust",
        entityId: variant.id,
        input:
          input.change === "set"
            ? { variantId: variant.id, sku: variant.sku, productName: name, mode: "SET", quantity: input.quantity, reason: input.reason }
            : { variantId: variant.id, sku: variant.sku, productName: name, mode: "DELTA", quantity: delta, reason: input.reason },
        snapshot: { quantity: current },
        summary: `Adjust stock of ${variant.sku}: ${current} → ${next}.`,
        display: {
          title: `Adjust stock: ${name}`,
          entityLabel: variant.sku,
          adminUrl: `/admin/inventory?q=${encodeURIComponent(variant.sku)}`,
          details: [
            { label: "Product", value: name },
            { label: "SKU", value: variant.sku },
            { label: "Available now", value: String(current) },
            { label: "Change", value: delta > 0 ? `+${delta}` : String(delta) },
            { label: "Available after", value: String(next) },
            { label: "Reason", value: untrusted(input.reason, 200) ?? "" },
          ],
          warnings,
        },
      });
    },
  }),
];
