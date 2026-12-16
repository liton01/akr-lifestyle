import "server-only";
import type { OrderStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import type { OrderCountsView, OrderDetailView, OrderMatchesView, OrderRow, OrdersView } from "@/lib/ai/types";
import { NotFoundError } from "@/lib/errors";
import { STAFF_TRANSITIONS } from "@/lib/order-status";
import { adminOrderWhere, getAdminOrder, type AdminOrderFilters } from "@/server/services/orders";
import { statusBreakdown } from "@/server/services/reports";
import { contactEmail, contactPhone, dateTimeLabel, decimalTaka, PERIOD_KEYS, periodInfo, resolveAiPeriod, untrusted } from "../format";
import { defineTool, type ToolContext } from "../registry";

const ORDER_STATUSES = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED", "CANCELLED", "RETURNED"] as const;
const MAX_ROWS = 25;

const limitInput = z.number().int().min(1).max(MAX_ROWS).optional().describe(`How many orders to show (default 10, max ${MAX_ROWS})`);
const periodInput = z.enum(PERIOD_KEYS).optional().describe("Time period by order date");
const dateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

const orderListSelect = {
  id: true,
  orderNumber: true,
  customerName: true,
  customerPhone: true,
  status: true,
  paymentStatus: true,
  paymentMethod: true,
  total: true,
  createdAt: true,
  shippingDistrict: true,
  _count: { select: { items: true } },
} satisfies Prisma.OrderSelect;

type OrderListRow = Prisma.OrderGetPayload<{ select: typeof orderListSelect }>;

export function toOrderRow(o: OrderListRow, ctx: ToolContext): OrderRow {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    customerName: untrusted(o.customerName, 80) ?? "",
    customerPhone: contactPhone(o.customerPhone, ctx.settings.ai.maskCustomerContacts),
    placedAt: o.createdAt.toISOString(),
    placedAtLabel: dateTimeLabel(o.createdAt, ctx.timeZone),
    total: decimalTaka(o.total),
    status: o.status,
    paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod,
    itemCount: o._count.items,
    district: o.shippingDistrict,
    nextStatuses: [...STAFF_TRANSITIONS[o.status]],
    adminUrl: `/admin/orders/${o.id}`,
  };
}

/** Orders matching the existing admin filters (adminOrderWhere) plus an optional extra condition. */
async function queryOrders(
  ctx: ToolContext,
  title: string,
  filters: Omit<AdminOrderFilters, "page" | "pageSize">,
  options: { extra?: Prisma.OrderWhereInput; limit?: number; period?: ReturnType<typeof resolveAiPeriod> } = {},
): Promise<OrdersView> {
  const limit = options.limit ?? 10;
  const where: Prisma.OrderWhereInput = { AND: [adminOrderWhere({ ...filters, page: 1, pageSize: limit }), options.extra ?? {}] };
  const orderBy: Prisma.OrderOrderByWithRelationInput = filters.sort === "oldest" ? { createdAt: "asc" } : filters.sort === "total-desc" ? { total: "desc" } : { createdAt: "desc" };
  const [rows, total] = await Promise.all([
    ctx.db.order.findMany({ where, orderBy: [orderBy, { id: "asc" }], take: limit, select: orderListSelect }),
    ctx.db.order.count({ where }),
  ]);
  return {
    view: "orders",
    title,
    total,
    rows: rows.map((o) => toOrderRow(o, ctx)),
    truncated: total > rows.length,
    ...(options.period ? { period: periodInfo(options.period, ctx.timeZone) } : {}),
  };
}

function periodFilter(ctx: ToolContext, input: { period?: (typeof PERIOD_KEYS)[number]; from?: string; to?: string }) {
  if (!input.period && !input.from) return { period: undefined, from: null, to: null };
  const period = resolveAiPeriod(input, ctx.timeZone, ctx.now);
  return { period, from: period.key === "all" ? null : period.from, to: period.key === "all" ? null : period.to };
}

export function normalizeOrderNumber(value: string) {
  return value.trim().replace(/^#/, "").replace(/\s+/g, "").toUpperCase().slice(0, 40);
}

/** Find one order by number (exact, then partial such as "#7K3QX"). Throws when none match. */
export async function findOrderByNumber(ctx: ToolContext, value: string): Promise<{ id: string } | { matches: OrderListRow[] }> {
  const number = normalizeOrderNumber(value);
  if (number.length < 3) throw new NotFoundError("Please give the order number (for example AKR261016-7K3QX).");
  const exact = await ctx.db.order.findUnique({ where: { orderNumber: number }, select: { id: true } });
  if (exact) return exact;
  const matches = await ctx.db.order.findMany({
    where: { orderNumber: { contains: number, mode: "insensitive" } },
    orderBy: { createdAt: "desc" },
    take: 6,
    select: orderListSelect,
  });
  if (matches.length === 1) return { id: matches[0]!.id };
  if (matches.length === 0) throw new NotFoundError(`No order matches “${number}”. Order numbers look like AKR261016-7K3QX.`);
  return { matches };
}

const orderPerm = ["order:read"] as const;

export const orderTools = [
  defineTool({
    name: "getPendingOrders",
    group: "orders",
    label: "Pending orders",
    description: "Orders waiting for confirmation (status PENDING), newest first.",
    permissions: [...orderPerm],
    input: z.object({ limit: limitInput, oldestFirst: z.boolean().optional().describe("Show the oldest waiting orders first") }),
    run: (input, ctx) => queryOrders(ctx, "Pending orders", { status: "PENDING", sort: input.oldestFirst ? "oldest" : "newest" }, { limit: input.limit }),
  }),
  defineTool({
    name: "getTodayOrders",
    group: "orders",
    label: "Today's orders",
    description: "Orders placed today (store time zone), optionally filtered by status.",
    permissions: [...orderPerm],
    input: z.object({ status: z.enum(ORDER_STATUSES).optional(), limit: limitInput }),
    run: (input, ctx) => {
      const period = resolveAiPeriod({ period: "today" }, ctx.timeZone, ctx.now);
      return queryOrders(ctx, "Today's orders", { status: input.status as OrderStatus | undefined, from: period.from, to: period.to }, { limit: input.limit, period });
    },
  }),
  defineTool({
    name: "getYesterdayOrders",
    group: "orders",
    label: "Yesterday's orders",
    description: "Orders placed yesterday (store time zone), optionally filtered by status.",
    permissions: [...orderPerm],
    input: z.object({ status: z.enum(ORDER_STATUSES).optional(), limit: limitInput }),
    run: (input, ctx) => {
      const period = resolveAiPeriod({ period: "yesterday" }, ctx.timeZone, ctx.now);
      return queryOrders(ctx, "Yesterday's orders", { status: input.status as OrderStatus | undefined, from: period.from, to: period.to }, { limit: input.limit, period });
    },
  }),
  defineTool({
    name: "getOrdersByStatus",
    group: "orders",
    label: "Orders by status",
    description:
      "Orders with one status (PENDING, CONFIRMED, PROCESSING, PACKED, SHIPPED, DELIVERED, CANCELLED or RETURNED), optionally within a period or custom date range.",
    permissions: [...orderPerm],
    input: z.object({ status: z.enum(ORDER_STATUSES), period: periodInput, from: dateInput, to: dateInput, limit: limitInput }),
    run: (input, ctx) => {
      const { period, from, to } = periodFilter(ctx, input);
      const label = input.status.charAt(0) + input.status.slice(1).toLowerCase();
      return queryOrders(ctx, `${label} orders`, { status: input.status, from, to }, { limit: input.limit, period });
    },
  }),
  defineTool({
    name: "getUnprocessedOrders",
    group: "orders",
    label: "Unprocessed orders",
    description: "Orders not yet being processed: PENDING (awaiting confirmation) and CONFIRMED (awaiting processing). Oldest first.",
    permissions: [...orderPerm],
    input: z.object({ limit: limitInput }),
    run: (input, ctx) => queryOrders(ctx, "Unprocessed orders", { sort: "oldest" }, { extra: { status: { in: ["PENDING", "CONFIRMED"] } }, limit: input.limit }),
  }),
  defineTool({
    name: "getOrdersAwaitingPayment",
    group: "orders",
    label: "Orders awaiting payment",
    description:
      "Open orders whose payment is still pending or failed: online (SSLCOMMERZ) orders not yet paid, and cash-on-delivery orders whose cash is not yet collected.",
    permissions: [...orderPerm],
    input: z.object({ paymentMethod: z.enum(["COD", "SSLCOMMERZ"]).optional(), limit: limitInput }),
    run: (input, ctx) =>
      queryOrders(
        ctx,
        input.paymentMethod === "SSLCOMMERZ" ? "Online orders awaiting payment" : input.paymentMethod === "COD" ? "Cash on delivery not yet collected" : "Orders awaiting payment",
        { paymentMethod: input.paymentMethod },
        { extra: { paymentStatus: { in: ["PENDING", "FAILED"] }, status: { notIn: ["CANCELLED", "RETURNED"] } }, limit: input.limit },
      ),
  }),
  defineTool({
    name: "searchOrdersByCustomer",
    group: "orders",
    label: "Search orders",
    description: "Search orders by customer name, email, phone number (last digits are enough) or part of the order number.",
    permissions: [...orderPerm],
    input: z.object({ query: z.string().trim().min(2).max(80), status: z.enum(ORDER_STATUSES).optional(), limit: limitInput }),
    run: (input, ctx) => queryOrders(ctx, `Orders matching “${untrusted(input.query, 40)}”`, { q: input.query, status: input.status as OrderStatus | undefined }, { limit: input.limit }),
  }),
  defineTool({
    name: "getOrderDetails",
    group: "orders",
    label: "Order details",
    description: "Full details of one order by its number (or a unique part of it): items, customer, delivery, payments, status history and returns.",
    permissions: [...orderPerm],
    input: z.object({ orderNumber: z.string().trim().min(3).max(40) }),
    run: async (input, ctx): Promise<OrderDetailView | OrderMatchesView> => {
      const found = await findOrderByNumber(ctx, input.orderNumber);
      if ("matches" in found) return { view: "orderMatches", query: normalizeOrderNumber(input.orderNumber), rows: found.matches.map((o) => toOrderRow(o, ctx)) };
      const order = await getAdminOrder(ctx.db, found.id);
      if (!order) throw new NotFoundError("Order not found.");
      const mask = ctx.settings.ai.maskCustomerContacts;
      const address = (order.shippingAddress ?? {}) as Record<string, unknown>;
      const addressText = ["addressLine", "area", "district", "postalCode"]
        .map((k) => (typeof address[k] === "string" ? (address[k] as string) : ""))
        .filter(Boolean)
        .join(", ");
      return {
        view: "orderDetail",
        order: {
          ...toOrderRow({ ...order, _count: { items: order.items.length } }, ctx),
          customerEmail: contactEmail(order.customerEmail, mask),
          shippingAddress: untrusted(addressText, 200) ?? "",
          deliveryZone: order.deliveryZoneName,
          subtotal: decimalTaka(order.subtotal),
          discount: decimalTaka(order.itemDiscountTotal) + decimalTaka(order.couponDiscount),
          deliveryFee: decimalTaka(order.deliveryFee),
          paidAmount: decimalTaka(order.paidAmount),
          refundedAmount: decimalTaka(order.refundedAmount),
          courierName: order.courierName,
          trackingNumber: order.trackingNumber,
          customerNote: untrusted(order.customerNote),
          adminNote: untrusted(order.adminNote),
          paymentDueBy: order.paymentDueBy ? dateTimeLabel(order.paymentDueBy, ctx.timeZone) : null,
          items: order.items.map((item) => ({
            name: item.productName,
            variant: item.variantName && item.variantName.toLowerCase() !== "default" ? item.variantName : null,
            sku: item.sku,
            quantity: item.quantity,
            returned: item.returnedQuantity,
            unitPrice: decimalTaka(item.finalUnitPrice),
            lineTotal: decimalTaka(item.lineTotal),
            imageUrl: item.imageUrl,
          })),
          history: order.statusHistory.map((h) => ({
            from: h.fromStatus,
            to: h.toStatus,
            at: dateTimeLabel(h.createdAt, ctx.timeZone),
            note: untrusted(h.note),
            by: h.actorType === "STAFF" ? (h.actor?.name ?? "Staff") : h.actorType === "CUSTOMER" ? "Customer" : "System",
          })),
          payments: order.payments.map((p) => ({ method: p.method, status: p.status, amount: decimalTaka(p.amount), at: dateTimeLabel(p.createdAt, ctx.timeZone) })),
          returns: order.returnRequests.map((r) => ({ returnNumber: r.returnNumber, status: r.status, reason: untrusted(r.reason, 120) ?? "" })),
        },
      };
    },
  }),
  defineTool({
    name: "countOrdersByStatus",
    group: "orders",
    label: "Order counts",
    description: "Number of orders in each status: all current orders, or those placed within a period.",
    permissions: [...orderPerm],
    input: z.object({ period: periodInput, from: dateInput, to: dateInput }),
    run: async (input, ctx): Promise<OrderCountsView> => {
      const { period, from, to } = periodFilter(ctx, input);
      const counts = await statusBreakdown(ctx.db, from ?? undefined, to ?? undefined);
      const rows = ORDER_STATUSES.map((status) => ({ status, count: counts[status] ?? 0 }));
      return {
        view: "orderCounts",
        title: period ? `Orders by status (${period.label})` : "Orders by status (all orders)",
        ...(period ? { period: periodInfo(period, ctx.timeZone) } : {}),
        counts: rows,
        total: rows.reduce((sum, r) => sum + r.count, 0),
      };
    },
  }),
];
