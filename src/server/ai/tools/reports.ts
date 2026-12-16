import "server-only";
import { z } from "zod";
import type { BusinessSummaryView, InventoryValuationView, SalesView } from "@/lib/ai/types";
import { can } from "@/lib/permissions";
import { committedStockByVariant } from "@/server/services/analytics";
import { inventorySummary, listInventory } from "@/server/services/inventory";
import { catalogCounts, dailyTrend, lowStockList, paymentMethodSplit, salesSummary, topProducts } from "@/server/services/reports";
import { PERIOD_KEYS, periodInfo, resolveAiPeriod, taka } from "../format";
import { defineTool } from "../registry";
import { STOCK_LOCATION } from "./inventory";
import { toSalesData } from "./sales";

export const PURCHASES_UNAVAILABLE = "Purchases and suppliers are not recorded in AKR Lifestyle yet, so there is no purchase data to report.";

const ORDER_STATUSES = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED", "CANCELLED", "RETURNED"] as const;

export const reportTools = [
  defineTool({
    name: "getBusinessSummary",
    group: "reports",
    label: "Business summary",
    description:
      "A snapshot of the business: today's and this month's sales (if the role may see sales), current order counts by status, stock health, low-stock items, active products, customers and live promotions.",
    permissions: ["dashboard:view"],
    input: z.object({}),
    run: async (_input, ctx): Promise<BusinessSummaryView> => {
      const showSales = can(ctx.user.role, "dashboard:view-sales");
      const today = resolveAiPeriod({ period: "today" }, ctx.timeZone, ctx.now);
      const month = resolveAiPeriod({ period: "thisMonth" }, ctx.timeZone, ctx.now);
      const [todaySales, monthSales, counts, low] = await Promise.all([
        showSales ? salesSummary(ctx.db, today.from, today.to) : Promise.resolve(null),
        showSales ? salesSummary(ctx.db, month.from, month.to) : Promise.resolve(null),
        catalogCounts(ctx.db, ctx.now),
        lowStockList(ctx.db, 8),
      ]);
      return {
        view: "businessSummary",
        today: todaySales ? toSalesData(todaySales) : null,
        month: monthSales ? toSalesData(monthSales) : null,
        orderCounts: ORDER_STATUSES.map((status) => ({ status, count: counts.statusCounts[status] ?? 0 })),
        stock: { skuCount: counts.inventory.skuCount, inStock: counts.inventory.inStock, lowStock: counts.inventory.lowStock, outOfStock: counts.inventory.outOfStock },
        lowStock: low.map((r) => ({ productName: r.productName, sku: r.sku, quantity: Number(r.quantity), reorderLevel: Number(r.threshold) })),
        catalog: {
          activeProducts: counts.activeProducts,
          customers: can(ctx.user.role, "customer:read") ? counts.totalCustomers : null,
          liveDiscounts: counts.liveDiscounts,
          activeCoupons: counts.activeCoupons,
        },
        purchases: { available: false, note: PURCHASES_UNAVAILABLE },
      };
    },
  }),
  defineTool({
    name: "getInventoryReport",
    group: "reports",
    label: "Inventory report",
    description: "Full inventory report: valuation, SKU counts by status, units committed to unshipped orders, plus the low-stock and out-of-stock lists.",
    permissions: ["reports:inventory"],
    input: z.object({}),
    run: async (_input, ctx): Promise<InventoryValuationView> => {
      const [summary, committed, low, out] = await Promise.all([
        inventorySummary(ctx.db),
        committedStockByVariant(ctx.db),
        listInventory(ctx.db, { stock: "low", sort: "stock-asc", page: 1, pageSize: 15 }),
        listInventory(ctx.db, { stock: "out", sort: "name", page: 1, pageSize: 15 }),
      ]);
      const asRows = (rows: typeof low.rows) =>
        rows.map((r) => {
          const held = committed.get(r.variantId) ?? 0;
          return {
            variantId: r.variantId,
            sku: r.sku,
            productName: r.productName,
            variantName: r.isDefault ? null : r.variantName,
            imageUrl: null,
            available: r.quantity,
            committed: held,
            onHand: r.quantity + held,
            reorderLevel: r.threshold,
            state: (r.quantity <= 0 ? "out" : r.quantity <= r.threshold ? "low" : "in") as "in" | "low" | "out",
            location: STOCK_LOCATION,
            adminUrl: `/admin/inventory?q=${encodeURIComponent(r.sku)}`,
          };
        });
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
        lists: [
          { title: "Low stock", rows: asRows(low.rows), total: low.total },
          { title: "Out of stock", rows: asRows(out.rows), total: out.total },
        ],
      };
    },
  }),
  defineTool({
    name: "getSalesReport",
    group: "reports",
    label: "Sales report",
    description: "Full sales report for a period: summary, daily trend (up to 92 days), best-selling products and the split by payment method.",
    permissions: ["reports:view"],
    input: z.object({
      period: z.enum(PERIOD_KEYS).optional(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    run: async (input, ctx): Promise<SalesView> => {
      const period = resolveAiPeriod(input, ctx.timeZone, ctx.now);
      const days = (period.to.getTime() - period.from.getTime()) / 86_400_000;
      const [summary, trend, top, methods] = await Promise.all([
        salesSummary(ctx.db, period.from, period.to),
        days <= 92 ? dailyTrend(ctx.db, period.from, period.to, ctx.timeZone) : Promise.resolve(null),
        topProducts(ctx.db, period.from, period.to, 8),
        paymentMethodSplit(ctx.db, period.from, period.to),
      ]);
      return {
        view: "sales",
        title: `Sales report: ${period.label}`,
        period: periodInfo(period, ctx.timeZone),
        summary: toSalesData(summary),
        ...(trend ? { trend: trend.map((t) => ({ day: t.day, orders: t.orders, gross: taka(t.gross) })) } : {}),
        topProducts: top.map((t) => ({ productName: t.productName, units: t.quantity, revenue: taka(t.revenue) })),
        paymentMethods: methods.map((m) => ({ method: m.method, orders: m.orders, total: taka(m.total) })),
      };
    },
  }),
];

