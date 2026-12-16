import { Prisma } from "@prisma/client";
import { toMinor } from "@/lib/money";
import type { Db } from "@/server/db";
import { stockState } from "@/server/services/inventory";

/**
 * Read-only business analysis that the existing reports do not cover. It is used by the AI
 * assistant and the AI dashboard. Money is in poisha; periods are [from, to) instants already
 * resolved in the store time zone. Existing definitions (gross sales, completed sales, refunds,
 * net sales) stay in reports.ts and are reused, never re-implemented here.
 *
 * Definitions added here:
 * • Committed stock — units in orders that are placed but not yet shipped (PENDING, CONFIRMED,
 *   PROCESSING, PACKED). Stock is deducted when an order is placed, so these units are no longer
 *   "available" but are still physically on hand. On hand = available + committed.
 * • Units sold — order quantity minus returned quantity, for orders placed in the period and not
 *   cancelled (the same rule as topProducts in reports.ts).
 * • Collected payments — successful payment records (online and cash on delivery) by the date
 *   they were verified.
 * • Outstanding — total minus paid amount for orders that are not cancelled/returned and whose
 *   payment is still pending or failed (cash-on-delivery orders are outstanding until collected).
 * • Product revenue / product cost / gross profit — for orders DELIVERED in the period (the basis
 *   of completed sales), on the units kept (quantity − returned). Cost uses the cost price
 *   snapshotted on each order line. Gross profit is only reported when every line has a cost.
 */

const COMMITTED_STATUSES = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED"] as const;
const minor = (value: Prisma.Decimal | null | undefined) => (value ? toMinor(value) : 0);

// ─── Stock ───────────────────────────────────────────────────────────────────

/** Units held by placed-but-unshipped orders, per variant. */
export async function committedStockByVariant(db: Db, variantIds?: string[]): Promise<Map<string, number>> {
  if (variantIds && variantIds.length === 0) return new Map();
  const filter = variantIds ? Prisma.sql`AND oi."variantId" IN (${Prisma.join(variantIds)})` : Prisma.empty;
  const rows = await db.$queryRaw<{ variantId: string; committed: number }[]>`
    SELECT oi."variantId", SUM(oi."quantity" - oi."returnedQuantity")::int AS "committed"
    FROM "OrderItem" oi
    JOIN "Order" o ON o."id" = oi."orderId"
    WHERE o."status"::text IN (${Prisma.join([...COMMITTED_STATUSES])}) AND oi."variantId" IS NOT NULL ${filter}
    GROUP BY oi."variantId"`;
  return new Map(rows.map((r) => [r.variantId, Number(r.committed)]));
}

export type StockMovementRow = {
  variantId: string;
  sku: string;
  variantName: string;
  isDefault: boolean;
  productId: string;
  productName: string;
  productSlug: string;
  imageUrl: string | null;
  quantity: number;
  threshold: number;
  state: "in" | "low" | "out";
  unitsSold: number;
  /** Average units sold per day over the period. */
  dailyRate: number;
  /** Days the available stock lasts at the current rate (null when nothing sold). */
  daysOfCover: number | null;
};

type VelocityMode = "fast" | "slow" | "restock" | "highest";

/**
 * Stock with sales velocity per active SKU of active products.
 * fast: most units sold · slow: in stock but fewest sold · highest: most units available ·
 * restock: low/out of stock, or less than `coverDays` of stock left at the current sales rate.
 */
export async function stockVelocity(
  db: Db,
  options: { from: Date; to: Date; mode: VelocityMode; take: number; coverDays?: number },
): Promise<StockMovementRow[]> {
  const days = Math.max(1, Math.round((options.to.getTime() - options.from.getTime()) / 86_400_000));
  const coverDays = options.coverDays ?? 30;
  const qty = Prisma.sql`COALESCE(i."quantity", 0)`;
  const threshold = Prisma.sql`COALESCE(i."lowStockThreshold", p."lowStockThreshold")`;
  const units = Prisma.sql`COALESCE(s."units", 0)`;
  const modeFilter =
    options.mode === "fast"
      ? Prisma.sql`AND ${units} > 0`
      : options.mode === "slow"
        ? Prisma.sql`AND ${qty} > 0`
        : options.mode === "restock"
          ? Prisma.sql`AND (${qty} <= ${threshold} OR (${units} > 0 AND ${qty}::numeric < ${units}::numeric * ${coverDays} / ${days}))`
          : Prisma.empty;
  const orderBy =
    options.mode === "fast"
      ? Prisma.sql`${units} DESC, p."name" ASC`
      : options.mode === "slow"
        ? Prisma.sql`${units} ASC, ${qty} DESC, p."name" ASC`
        : options.mode === "restock"
          ? Prisma.sql`(${qty} <= 0) DESC, ${units} DESC, ${qty} ASC`
          : Prisma.sql`${qty} DESC, p."name" ASC`;

  const rows = await db.$queryRaw<
    Omit<StockMovementRow, "state" | "dailyRate" | "daysOfCover">[]
  >`
    WITH s AS (
      SELECT oi."variantId", SUM(oi."quantity" - oi."returnedQuantity") AS "units"
      FROM "OrderItem" oi
      JOIN "Order" o ON o."id" = oi."orderId"
      WHERE o."createdAt" >= ${options.from} AND o."createdAt" < ${options.to}
        AND o."status" <> 'CANCELLED' AND oi."variantId" IS NOT NULL
      GROUP BY oi."variantId"
    )
    SELECT v."id" AS "variantId", v."sku", v."name" AS "variantName", v."isDefault",
           p."id" AS "productId", p."name" AS "productName", p."slug" AS "productSlug",
           COALESCE(v."imageUrl", (SELECT pi."url" FROM "ProductImage" pi WHERE pi."productId" = p."id" ORDER BY pi."sortOrder" ASC LIMIT 1)) AS "imageUrl",
           ${qty}::int AS "quantity", ${threshold}::int AS "threshold", ${units}::int AS "unitsSold"
    FROM "ProductVariant" v
    JOIN "Product" p ON p."id" = v."productId"
    LEFT JOIN "Inventory" i ON i."variantId" = v."id"
    LEFT JOIN s ON s."variantId" = v."id"
    WHERE p."status" = 'ACTIVE' AND v."isActive" = true ${modeFilter}
    ORDER BY ${orderBy}
    LIMIT ${options.take}`;

  return rows.map((r) => {
    const quantity = Number(r.quantity);
    const unitsSold = Number(r.unitsSold);
    const dailyRate = unitsSold / days;
    return {
      ...r,
      quantity,
      threshold: Number(r.threshold),
      unitsSold,
      state: stockState(quantity, Number(r.threshold)),
      dailyRate: Math.round(dailyRate * 100) / 100,
      daysOfCover: dailyRate > 0 ? Math.round((quantity / dailyRate) * 10) / 10 : null,
    };
  });
}

/**
 * Suggested reorder quantity: enough for `coverDays` of sales at the current rate, and never
 * less than twice the low-stock threshold, minus what is available. A recommendation only.
 */
export function suggestedReorderQuantity(row: Pick<StockMovementRow, "quantity" | "threshold" | "dailyRate">, coverDays = 30) {
  const target = Math.max(row.threshold * 2, Math.ceil(row.dailyRate * coverDays));
  return Math.max(0, target - row.quantity);
}

// ─── Sales breakdowns ────────────────────────────────────────────────────────

/** Item revenue (Σ line totals) and units sold per category for non-cancelled orders placed in the period. */
export async function salesByCategory(db: Db, from: Date, to: Date) {
  const rows = await db.$queryRaw<{ categoryId: string | null; categoryName: string | null; parentName: string | null; units: bigint; revenue: Prisma.Decimal | null; orders: bigint }[]>`
    SELECT c."id" AS "categoryId", c."name" AS "categoryName", pc."name" AS "parentName",
           SUM(oi."quantity" - oi."returnedQuantity") AS "units",
           SUM(oi."lineTotal") AS "revenue",
           COUNT(DISTINCT o."id") AS "orders"
    FROM "OrderItem" oi
    JOIN "Order" o ON o."id" = oi."orderId"
    LEFT JOIN "Product" p ON p."id" = oi."productId"
    LEFT JOIN "Category" c ON c."id" = p."categoryId"
    LEFT JOIN "Category" pc ON pc."id" = c."parentId"
    WHERE o."createdAt" >= ${from} AND o."createdAt" < ${to} AND o."status" <> 'CANCELLED'
    GROUP BY c."id", c."name", pc."name"
    ORDER BY "revenue" DESC NULLS LAST`;
  return rows.map((r) => ({
    categoryId: r.categoryId,
    categoryName: r.categoryName ?? "Deleted product",
    parentName: r.parentName,
    units: Number(r.units),
    revenue: minor(r.revenue),
    orders: Number(r.orders),
  }));
}

/** Customers ranked by spend on non-cancelled orders placed in the period (guests grouped by phone). */
export async function topCustomers(db: Db, from: Date, to: Date, take = 10) {
  const rows = await db.$queryRaw<{ customerKey: string; userId: string | null; name: string; phone: string; orders: bigint; spent: Prisma.Decimal | null; lastOrderAt: Date }[]>`
    SELECT COALESCE(o."userId", 'guest:' || o."customerPhone") AS "customerKey",
           MAX(o."userId") AS "userId", MAX(o."customerName") AS "name", MAX(o."customerPhone") AS "phone",
           COUNT(*) AS "orders", SUM(o."total") AS "spent", MAX(o."createdAt") AS "lastOrderAt"
    FROM "Order" o
    WHERE o."createdAt" >= ${from} AND o."createdAt" < ${to} AND o."status" <> 'CANCELLED'
    GROUP BY 1
    ORDER BY "spent" DESC NULLS LAST
    LIMIT ${take}`;
  return rows.map((r) => ({
    userId: r.userId,
    isGuest: r.userId === null,
    name: r.name,
    phone: r.phone,
    orders: Number(r.orders),
    spent: minor(r.spent),
    lastOrderAt: r.lastOrderAt,
  }));
}

// ─── Payments ────────────────────────────────────────────────────────────────

/** Collected in the period (by verification date) plus the current outstanding balance. */
export async function paymentCollection(db: Db, from: Date, to: Date) {
  const [collected, outstanding] = await Promise.all([
    db.payment.groupBy({
      by: ["method"],
      _sum: { amount: true },
      _count: true,
      where: { status: "SUCCEEDED", verifiedAt: { gte: from, lt: to } },
    }),
    db.$queryRaw<{ paymentMethod: string; paymentStatus: string; orders: bigint; due: Prisma.Decimal | null }[]>`
      SELECT "paymentMethod"::text AS "paymentMethod", "paymentStatus"::text AS "paymentStatus",
             COUNT(*) AS "orders", SUM("total" - "paidAmount") AS "due"
      FROM "Order"
      WHERE "status" NOT IN ('CANCELLED', 'RETURNED') AND "paymentStatus" IN ('PENDING', 'FAILED') AND "total" > "paidAmount"
      GROUP BY 1, 2`,
  ]);
  const collectedRows = collected.map((g) => ({ method: g.method, payments: g._count, amount: minor(g._sum.amount) }));
  const outstandingRows = outstanding.map((r) => ({ method: r.paymentMethod, paymentStatus: r.paymentStatus, orders: Number(r.orders), amount: minor(r.due) }));
  return {
    collected: collectedRows,
    collectedTotal: collectedRows.reduce((sum, r) => sum + r.amount, 0),
    outstanding: outstandingRows,
    outstandingTotal: outstandingRows.reduce((sum, r) => sum + r.amount, 0),
    outstandingOrders: outstandingRows.reduce((sum, r) => sum + r.orders, 0),
  };
}

// ─── Profit ──────────────────────────────────────────────────────────────────

export type ProfitSummary = {
  deliveredOrders: number;
  /** Item revenue on kept units (after item and coupon discounts). */
  productRevenue: number;
  deliveryFees: number;
  /** Cost of kept units that have a cost snapshot. */
  productCost: number;
  linesSold: number;
  linesMissingCost: number;
  /** null when any sold line has no cost price recorded. */
  grossProfit: number | null;
  grossMarginPercent: number | null;
};

export async function profitSummary(db: Db, from: Date, to: Date): Promise<ProfitSummary> {
  const [lines, orders] = await Promise.all([
    db.$queryRaw<{ revenue: Prisma.Decimal | null; cost: Prisma.Decimal | null; lines: bigint; missing: bigint }[]>`
      SELECT
        SUM(ROUND(oi."lineTotal" * (oi."quantity" - oi."returnedQuantity") / oi."quantity", 2)) AS "revenue",
        SUM(oi."costPriceSnapshot" * (oi."quantity" - oi."returnedQuantity")) AS "cost",
        COUNT(*) FILTER (WHERE oi."quantity" > oi."returnedQuantity") AS "lines",
        COUNT(*) FILTER (WHERE oi."quantity" > oi."returnedQuantity" AND oi."costPriceSnapshot" IS NULL) AS "missing"
      FROM "OrderItem" oi
      JOIN "Order" o ON o."id" = oi."orderId"
      WHERE o."deliveredAt" >= ${from} AND o."deliveredAt" < ${to}`,
    db.order.aggregate({ _sum: { deliveryFee: true }, _count: true, where: { deliveredAt: { gte: from, lt: to } } }),
  ]);
  const row = lines[0];
  const productRevenue = minor(row?.revenue);
  const productCost = minor(row?.cost);
  const linesMissingCost = Number(row?.missing ?? 0);
  const grossProfit = linesMissingCost === 0 ? productRevenue - productCost : null;
  return {
    deliveredOrders: orders._count,
    productRevenue,
    deliveryFees: minor(orders._sum.deliveryFee),
    productCost,
    linesSold: Number(row?.lines ?? 0),
    linesMissingCost,
    grossProfit,
    grossMarginPercent: grossProfit !== null && productRevenue > 0 ? Math.round((grossProfit / productRevenue) * 1000) / 10 : null,
  };
}
