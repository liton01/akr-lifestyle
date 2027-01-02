import "server-only";
import type { InventoryMovementType, Prisma } from "@prisma/client";
import { z } from "zod";
import type { InventoryValuationView, StockHistoryView, StockRow, StockView } from "@/lib/ai/types";
import { can } from "@/lib/permissions";
import { committedStockByVariant, stockVelocity, suggestedReorderQuantity, type StockMovementRow } from "@/server/services/analytics";
import { inventorySummary, listInventory, listMovements, stockState, type InventoryRow } from "@/server/services/inventory";
import { dateTimeLabel, PERIOD_KEYS, periodInfo, resolveAiPeriod, taka, untrusted } from "../format";
import { defineTool, type ToolContext } from "../registry";

/** The store keeps one stock pool (no warehouses or locations in the schema). */
export const STOCK_LOCATION = "Main stock";
const MAX_ROWS = 30;
const limitInput = z.number().int().min(1).max(MAX_ROWS).optional().describe(`How many products to show (default 15, max ${MAX_ROWS})`);
const MOVEMENT_TYPES = ["INITIAL_STOCK", "ORDER_PLACED", "ORDER_CANCELLED", "RETURN_RESTOCK", "MANUAL_ADJUSTMENT", "PURCHASE", "INVOICE_SALE"] as const;

async function imagesFor(ctx: ToolContext, variantIds: string[]) {
  if (variantIds.length === 0) return new Map<string, string | null>();
  const variants = await ctx.db.productVariant.findMany({
    where: { id: { in: variantIds } },
    select: { id: true, imageUrl: true, product: { select: { images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } } } },
  });
  return new Map(variants.map((v) => [v.id, v.imageUrl ?? v.product.images[0]?.url ?? null]));
}

function variantLabel(name: string, isDefault: boolean) {
  return isDefault || name.toLowerCase() === "default" ? null : name;
}

async function toStockRows(ctx: ToolContext, rows: InventoryRow[]): Promise<StockRow[]> {
  const ids = rows.map((r) => r.variantId);
  const [committed, images] = await Promise.all([committedStockByVariant(ctx.db, ids), imagesFor(ctx, ids)]);
  return rows.map((r) => {
    const held = committed.get(r.variantId) ?? 0;
    return {
      variantId: r.variantId,
      sku: r.sku,
      productName: r.productName,
      variantName: variantLabel(r.variantName, r.isDefault),
      imageUrl: images.get(r.variantId) ?? null,
      available: r.quantity,
      committed: held,
      onHand: r.quantity + held,
      reorderLevel: r.threshold,
      state: stockState(r.quantity, r.threshold),
      location: STOCK_LOCATION,
      adminUrl: `/admin/inventory?q=${encodeURIComponent(r.sku)}`,
    };
  });
}

async function velocityRows(ctx: ToolContext, rows: StockMovementRow[], coverDays?: number): Promise<StockRow[]> {
  const committed = await committedStockByVariant(ctx.db, rows.map((r) => r.variantId));
  return rows.map((r) => {
    const held = committed.get(r.variantId) ?? 0;
    return {
      variantId: r.variantId,
      sku: r.sku,
      productName: r.productName,
      variantName: variantLabel(r.variantName, r.isDefault),
      imageUrl: r.imageUrl,
      available: r.quantity,
      committed: held,
      onHand: r.quantity + held,
      reorderLevel: r.threshold,
      state: r.state,
      location: STOCK_LOCATION,
      unitsSold: r.unitsSold,
      dailyRate: r.dailyRate,
      daysOfCover: r.daysOfCover,
      ...(coverDays ? { suggestedReorder: suggestedReorderQuantity(r, coverDays) } : {}),
      adminUrl: `/admin/inventory?q=${encodeURIComponent(r.sku)}`,
    };
  });
}

async function inventoryList(ctx: ToolContext, title: string, options: Parameters<typeof listInventory>[1], note?: string): Promise<StockView> {
  const { rows, total } = await listInventory(ctx.db, options);
  return { view: "stock", title, total, rows: await toStockRows(ctx, rows), truncated: total > rows.length, ...(note ? { note } : {}) };
}

const AVAILABILITY_NOTE = "Available = can still be sold. Committed = in orders not shipped yet. On hand = available + committed.";

export const inventoryTools = [
  defineTool({
    name: "getStockBalance",
    group: "inventory",
    label: "Stock balance",
    description: "Current stock per SKU (available, committed to unshipped orders, on hand, reorder level, status). Search by product name or SKU, or omit to list all.",
    permissions: ["inventory:read"],
    input: z.object({ search: z.string().trim().min(1).max(80).optional(), limit: limitInput }),
    run: (input, ctx) =>
      inventoryList(ctx, input.search ? `Stock for “${untrusted(input.search, 40)}”` : "Current stock", { q: input.search, sort: "name", page: 1, pageSize: input.limit ?? 15 }, AVAILABILITY_NOTE),
  }),
  defineTool({
    name: "getLowStockProducts",
    group: "inventory",
    label: "Low stock",
    description: "SKUs at or below their reorder level but not out of stock, lowest first.",
    permissions: ["inventory:read"],
    input: z.object({ limit: limitInput }),
    run: (input, ctx) => inventoryList(ctx, "Low stock", { stock: "low", sort: "stock-asc", page: 1, pageSize: input.limit ?? 15 }, AVAILABILITY_NOTE),
  }),
  defineTool({
    name: "getOutOfStockProducts",
    group: "inventory",
    label: "Out of stock",
    description: "SKUs with no available stock.",
    permissions: ["inventory:read"],
    input: z.object({ limit: limitInput }),
    run: (input, ctx) => inventoryList(ctx, "Out of stock", { stock: "out", sort: "name", page: 1, pageSize: input.limit ?? 15 }, AVAILABILITY_NOTE),
  }),
  defineTool({
    name: "getHighestStockProducts",
    group: "inventory",
    label: "Highest stock",
    description: "SKUs with the most available units.",
    permissions: ["inventory:read"],
    input: z.object({ limit: limitInput }),
    run: (input, ctx) => inventoryList(ctx, "Highest stock", { sort: "stock-desc", page: 1, pageSize: input.limit ?? 10 }),
  }),
  defineTool({
    name: "getStockHistory",
    group: "inventory",
    label: "Stock history",
    description: "Stock movement history (order deductions, cancellations, return restocks, manual adjustments), newest first. Filter by SKU or product name and/or movement type.",
    permissions: ["inventory:read"],
    input: z.object({ search: z.string().trim().min(1).max(80).optional(), type: z.enum(MOVEMENT_TYPES).optional(), limit: limitInput }),
    run: async (input, ctx): Promise<StockHistoryView> => {
      const limit = input.limit ?? 15;
      const type = input.type as InventoryMovementType | undefined;
      let rows: Awaited<ReturnType<typeof listMovements>>["rows"];
      let total: number;
      const exact = input.search ? await ctx.db.productVariant.findFirst({ where: { sku: { equals: input.search, mode: "insensitive" } }, select: { id: true } }) : null;
      if (exact || !input.search) {
        ({ rows, total } = await listMovements(ctx.db, { variantId: exact?.id, type, page: 1, pageSize: limit }));
      } else {
        const where: Prisma.InventoryMovementWhereInput = {
          ...(type ? { type } : {}),
          OR: [{ sku: { contains: input.search, mode: "insensitive" } }, { productName: { contains: input.search, mode: "insensitive" } }],
        };
        [rows, total] = await Promise.all([
          ctx.db.inventoryMovement.findMany({
            where,
            orderBy: { createdAt: "desc" },
            take: limit,
            include: { actor: { select: { name: true, email: true } }, order: { select: { id: true, orderNumber: true } }, returnRequest: { select: { id: true, returnNumber: true } } },
          }),
          ctx.db.inventoryMovement.count({ where }),
        ]);
      }
      return {
        view: "stockHistory",
        title: input.search ? `Stock history for “${untrusted(input.search, 40)}”` : "Recent stock movements",
        total,
        rows: rows.map((m) => ({
          at: dateTimeLabel(m.createdAt, ctx.timeZone),
          sku: m.sku,
          productName: m.productName,
          type: m.type,
          change: m.quantityChange,
          before: m.quantityBefore,
          after: m.quantityAfter,
          reason: untrusted(m.reason, 160),
          reference: m.order?.orderNumber ?? m.returnRequest?.returnNumber ?? null,
          by: m.actor?.name ?? (m.type === "ORDER_PLACED" || m.type === "ORDER_CANCELLED" ? "Order" : "System"),
        })),
      };
    },
  }),
  defineTool({
    name: "getInventoryValuation",
    group: "inventory",
    label: "Inventory valuation",
    description: "Stock value at selling price (and at cost for roles allowed to see cost), SKU counts by status, total units and units committed to unshipped orders.",
    permissions: ["inventory:read"],
    input: z.object({}),
    run: async (_input, ctx): Promise<InventoryValuationView> => {
      const [summary, committed] = await Promise.all([inventorySummary(ctx.db), committedStockByVariant(ctx.db)]);
      return {
        view: "valuation",
        skuCount: summary.skuCount,
        totalUnits: summary.totalUnits,
        inStock: summary.inStock,
        lowStock: summary.lowStock,
        outOfStock: summary.outOfStock,
        retailValue: taka(summary.retailValue),
        costValue: can(ctx.user.role, "product:view-cost") ? taka(summary.costValue) : null,
        committedUnits: [...committed.values()].reduce((sum, n) => sum + n, 0),
        location: STOCK_LOCATION,
      };
    },
  }),
  defineTool({
    name: "getFastMovingProducts",
    group: "inventory",
    label: "Fast-moving products",
    description: "SKUs selling the most units in a period (default last 30 days), with daily sales rate and days of stock left.",
    permissions: ["inventory:read"],
    input: z.object({ period: z.enum(PERIOD_KEYS).optional(), limit: limitInput }),
    run: async (input, ctx): Promise<StockView> => {
      const period = resolveAiPeriod({ period: input.period ?? "last30Days" }, ctx.timeZone, ctx.now);
      const rows = await stockVelocity(ctx.db, { from: period.from, to: period.to, mode: "fast", take: input.limit ?? 10 });
      return { view: "stock", title: `Fast-moving products (${period.label})`, total: rows.length, rows: await velocityRows(ctx, rows), truncated: false, period: periodInfo(period, ctx.timeZone) };
    },
  }),
  defineTool({
    name: "getSlowMovingProducts",
    group: "inventory",
    label: "Slow-moving products",
    description: "In-stock SKUs that sold the fewest units in a period (default last 30 days): candidates for promotion or less reordering.",
    permissions: ["inventory:read"],
    input: z.object({ period: z.enum(PERIOD_KEYS).optional(), limit: limitInput }),
    run: async (input, ctx): Promise<StockView> => {
      const period = resolveAiPeriod({ period: input.period ?? "last30Days" }, ctx.timeZone, ctx.now);
      const rows = await stockVelocity(ctx.db, { from: period.from, to: period.to, mode: "slow", take: input.limit ?? 10 });
      return { view: "stock", title: `Slow-moving products (${period.label})`, total: rows.length, rows: await velocityRows(ctx, rows), truncated: false, period: periodInfo(period, ctx.timeZone) };
    },
  }),
  defineTool({
    name: "getRestockRecommendations",
    group: "inventory",
    label: "Restock recommendations",
    description:
      "SKUs that need restocking: at/below reorder level, out of stock, or with fewer days of stock left than the cover target at the recent sales rate. Includes a suggested reorder quantity (a recommendation only).",
    permissions: ["inventory:read"],
    input: z.object({
      period: z.enum(PERIOD_KEYS).optional().describe("Sales period used for the sales rate (default last 30 days)"),
      coverDays: z.number().int().min(7).max(120).optional().describe("Days of stock to cover (default 30)"),
      limit: limitInput,
    }),
    run: async (input, ctx): Promise<StockView> => {
      const period = resolveAiPeriod({ period: input.period ?? "last30Days" }, ctx.timeZone, ctx.now);
      const coverDays = input.coverDays ?? 30;
      const rows = await stockVelocity(ctx.db, { from: period.from, to: period.to, mode: "restock", take: input.limit ?? 15, coverDays });
      return {
        view: "stock",
        title: "Restock recommendations",
        total: rows.length,
        rows: await velocityRows(ctx, rows, coverDays),
        truncated: false,
        period: periodInfo(period, ctx.timeZone),
        note: `Suggested quantity covers ${coverDays} days at the ${period.label.toLowerCase()} sales rate and is at least twice the reorder level. Purchasing is not recorded in the system, so check supplier lead times.`,
      };
    },
  }),
];
