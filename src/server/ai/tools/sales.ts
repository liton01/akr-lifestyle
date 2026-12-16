import "server-only";
import { z } from "zod";
import type { CategorySalesView, PaymentsView, ProfitView, SalesComparisonView, SalesSummaryData, SalesView, TopCustomersView, TopProductsView } from "@/lib/ai/types";
import { toMinor } from "@/lib/money";
import { paymentCollection, profitSummary, salesByCategory, topCustomers } from "@/server/services/analytics";
import { dailyTrend, salesSummary, topProducts, type SalesSummary } from "@/server/services/reports";
import { contactPhone, dateLabel, PERIOD_KEYS, periodInfo, previousPeriod, resolveAiPeriod, taka, untrusted, type ResolvedPeriod } from "../format";
import { defineTool, type ToolContext } from "../registry";

/**
 * Sales and financial tools. Gross sales, completed sales, refunds and net sales come straight
 * from reports.ts (the dashboard's own definitions); the extra figures come from analytics.ts.
 * Nothing is estimated: unavailable figures (expenses, net profit) are returned as null with a
 * reason.
 */

const periodSchema = z.object({
  period: z.enum(PERIOD_KEYS).optional().describe("Named period in the store time zone (default last30Days)"),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Custom start date YYYY-MM-DD (with `to`)"),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Custom end date YYYY-MM-DD, inclusive"),
});

export function toSalesData(s: SalesSummary): SalesSummaryData {
  return {
    grossSales: taka(s.grossSales),
    ordersPlaced: s.ordersPlaced,
    averageOrderValue: taka(s.averageOrderValue),
    completedSales: taka(s.completedSales),
    completedOrders: s.completedOrders,
    refunds: taka(s.refunds),
    netSales: taka(s.netSales),
    cancelledOrders: s.cancelledOrders,
    cancelledValue: taka(s.cancelledValue),
  };
}

async function salesView(ctx: ToolContext, title: string, period: ResolvedPeriod, withTrend: boolean): Promise<SalesView> {
  const days = (period.to.getTime() - period.from.getTime()) / 86_400_000;
  const [summary, trend] = await Promise.all([
    salesSummary(ctx.db, period.from, period.to),
    withTrend && days <= 92 ? dailyTrend(ctx.db, period.from, period.to, ctx.timeZone) : Promise.resolve(null),
  ]);
  return {
    view: "sales",
    title,
    period: periodInfo(period, ctx.timeZone),
    summary: toSalesData(summary),
    ...(trend ? { trend: trend.map((t) => ({ day: t.day, orders: t.orders, gross: taka(t.gross) })) } : {}),
  };
}

function change(current: number, previous: number) {
  return previous === 0 ? (current === 0 ? 0 : null) : Math.round(((current - previous) / previous) * 1000) / 10;
}

export const salesTools = [
  defineTool({
    name: "getTodaySales",
    group: "sales",
    label: "Today's sales",
    description: "Today's sales (store time zone): gross sales, orders, average order value, completed sales, refunds, net sales and cancellations.",
    permissions: ["dashboard:view-sales"],
    input: z.object({}),
    run: (_input, ctx) => salesView(ctx, "Today's sales", resolveAiPeriod({ period: "today" }, ctx.timeZone, ctx.now), false),
  }),
  defineTool({
    name: "getMonthlySales",
    group: "sales",
    label: "Monthly sales",
    description: "Sales for this month (to date) or last month, with a day-by-day trend.",
    permissions: ["dashboard:view-sales"],
    input: z.object({ month: z.enum(["this", "last"]).optional().describe("Which month (default this)") }),
    run: (input, ctx) => {
      const period = resolveAiPeriod({ period: input.month === "last" ? "lastMonth" : "thisMonth" }, ctx.timeZone, ctx.now);
      return salesView(ctx, input.month === "last" ? "Last month's sales" : "This month's sales", period, true);
    },
  }),
  defineTool({
    name: "getSalesSummary",
    group: "sales",
    label: "Sales summary",
    description:
      "Sales for any period (today, yesterday, last7Days for weekly, last30Days, thisMonth, lastMonth, last90Days, thisYear, all) or a custom date range, with a daily trend for periods up to 92 days.",
    permissions: ["reports:view"],
    input: periodSchema,
    run: (input, ctx) => {
      const period = resolveAiPeriod(input, ctx.timeZone, ctx.now);
      return salesView(ctx, `Sales: ${period.label}`, period, true);
    },
  }),
  defineTool({
    name: "compareSalesPeriods",
    group: "sales",
    label: "Compare sales",
    description:
      "Compare sales for a period with the period before it. thisMonth is compared with the same number of days last month; lastMonth with the month before; other periods with the preceding period of equal length.",
    permissions: ["reports:view"],
    input: periodSchema,
    run: async (input, ctx): Promise<SalesComparisonView> => {
      const current = resolveAiPeriod({ ...input, period: input.period ?? "thisMonth" }, ctx.timeZone, ctx.now);
      const previous = previousPeriod(current, ctx.timeZone);
      const [a, b] = await Promise.all([salesSummary(ctx.db, current.from, current.to), salesSummary(ctx.db, previous.from, previous.to)]);
      const cur = toSalesData(a);
      const prev = toSalesData(b);
      const metrics: [string, keyof SalesSummaryData][] = [
        ["Gross sales", "grossSales"],
        ["Orders placed", "ordersPlaced"],
        ["Average order value", "averageOrderValue"],
        ["Completed sales", "completedSales"],
        ["Refunds", "refunds"],
        ["Net sales", "netSales"],
        ["Cancelled orders", "cancelledOrders"],
      ];
      return {
        view: "salesComparison",
        current: { period: periodInfo(current, ctx.timeZone), summary: cur },
        previous: { period: periodInfo(previous, ctx.timeZone), summary: prev },
        changes: metrics.map(([metric, key]) => ({ metric, current: cur[key], previous: prev[key], changePercent: change(cur[key], prev[key]) })),
      };
    },
  }),
  defineTool({
    name: "getTopSellingProducts",
    group: "sales",
    label: "Best-selling products",
    description: "Best-selling products by units sold (net of returns) in a period, with item revenue.",
    permissions: ["reports:view"],
    input: periodSchema.extend({ limit: z.number().int().min(1).max(25).optional() }),
    run: async (input, ctx): Promise<TopProductsView> => {
      const period = resolveAiPeriod(input, ctx.timeZone, ctx.now);
      const rows = await topProducts(ctx.db, period.from, period.to, input.limit ?? 10);
      return { view: "topProducts", period: periodInfo(period, ctx.timeZone), rows: rows.map((r) => ({ productName: r.productName, units: r.quantity, revenue: taka(r.revenue) })) };
    },
  }),
  defineTool({
    name: "getTopCustomers",
    group: "sales",
    label: "Top customers",
    description: "Customers who spent the most on non-cancelled orders in a period (guests are grouped by phone number).",
    permissions: ["reports:view", "customer:read"],
    input: periodSchema.extend({ limit: z.number().int().min(1).max(25).optional() }),
    run: async (input, ctx): Promise<TopCustomersView> => {
      const period = resolveAiPeriod(input, ctx.timeZone, ctx.now);
      const rows = await topCustomers(ctx.db, period.from, period.to, input.limit ?? 10);
      return {
        view: "topCustomers",
        period: periodInfo(period, ctx.timeZone),
        rows: rows.map((r) => ({
          name: untrusted(r.name, 80) ?? "",
          phone: contactPhone(r.phone, ctx.settings.ai.maskCustomerContacts),
          isGuest: r.isGuest,
          orders: r.orders,
          spent: taka(r.spent),
          lastOrder: dateLabel(r.lastOrderAt, ctx.timeZone),
        })),
      };
    },
  }),
  defineTool({
    name: "getSalesByCategory",
    group: "sales",
    label: "Sales by category",
    description: "Item revenue, units sold and order count per product category for non-cancelled orders placed in a period.",
    permissions: ["reports:view"],
    input: periodSchema,
    run: async (input, ctx): Promise<CategorySalesView> => {
      const period = resolveAiPeriod(input, ctx.timeZone, ctx.now);
      const rows = await salesByCategory(ctx.db, period.from, period.to);
      return {
        view: "categorySales",
        period: periodInfo(period, ctx.timeZone),
        rows: rows.map((r) => ({ category: r.categoryName, parent: r.parentName, units: r.units, revenue: taka(r.revenue), orders: r.orders })),
      };
    },
  }),
  defineTool({
    name: "getPaymentSummary",
    group: "sales",
    label: "Payments",
    description:
      "Payments collected in a period (online and cash on delivery, by date confirmed), refunds in the period, and the current outstanding amount on open orders (unpaid online orders and uncollected cash on delivery).",
    permissions: ["reports:view"],
    input: periodSchema,
    run: async (input, ctx): Promise<PaymentsView> => {
      const period = resolveAiPeriod(input, ctx.timeZone, ctx.now);
      const [collection, summary] = await Promise.all([paymentCollection(ctx.db, period.from, period.to), salesSummary(ctx.db, period.from, period.to)]);
      return {
        view: "payments",
        period: periodInfo(period, ctx.timeZone),
        collectedTotal: taka(collection.collectedTotal),
        collected: collection.collected.map((c) => ({ method: c.method, payments: c.payments, amount: taka(c.amount) })),
        refunds: taka(summary.refunds),
        outstandingTotal: taka(collection.outstandingTotal),
        outstandingOrders: collection.outstandingOrders,
        outstanding: collection.outstanding.map((o) => ({ method: o.method, paymentStatus: o.paymentStatus, orders: o.orders, amount: taka(o.amount) })),
      };
    },
  }),
  defineTool({
    name: "getProfitAndLoss",
    group: "sales",
    label: "Profit and loss",
    description:
      "Profit and loss for a period: order value, gross sales, net sales, collected payments, refunds, product cost, gross profit, operating expenses and net profit. Figures the store does not record (operating expenses, so net profit) are reported as unavailable, never estimated.",
    permissions: ["reports:view", "product:view-cost"],
    input: periodSchema,
    run: async (input, ctx): Promise<ProfitView> => {
      const period = resolveAiPeriod(input, ctx.timeZone, ctx.now);
      const [summary, profit, collection, placed] = await Promise.all([
        salesSummary(ctx.db, period.from, period.to),
        profitSummary(ctx.db, period.from, period.to),
        paymentCollection(ctx.db, period.from, period.to),
        ctx.db.order.aggregate({ _sum: { total: true }, where: { createdAt: { gte: period.from, lt: period.to } } }),
      ]);
      const orderValue = placed._sum.total ? toMinor(placed._sum.total) : 0;
      const missing = profit.linesMissingCost;
      return {
        view: "profit",
        period: periodInfo(period, ctx.timeZone),
        lines: [
          { key: "orderValue", label: "Order value", value: taka(orderValue), note: "Total of all orders placed in the period, including ones later cancelled." },
          { key: "grossSales", label: "Gross sales", value: taka(summary.grossSales), note: "Orders placed in the period, excluding cancelled orders." },
          { key: "completedSales", label: "Completed sales", value: taka(summary.completedSales), note: "Orders delivered in the period." },
          { key: "refunds", label: "Refunds", value: taka(summary.refunds), note: "Completed refunds recorded in the period." },
          { key: "netSales", label: "Net sales", value: taka(summary.netSales), note: "Completed sales minus refunds." },
          { key: "collected", label: "Collected payments", value: taka(collection.collectedTotal), note: "Online and cash-on-delivery payments confirmed in the period." },
          { key: "productRevenue", label: "Product revenue (delivered)", value: taka(profit.productRevenue), note: "Item revenue of delivered orders on units kept (after returns), excluding delivery fees." },
          { key: "productCost", label: "Product cost", value: missing ? null : taka(profit.productCost), note: missing ? `${missing} sold line(s) have no cost price recorded, so cost is incomplete.` : "Cost price recorded on each order line at the time of sale." },
          {
            key: "grossProfit",
            label: "Gross profit",
            value: profit.grossProfit === null ? null : taka(profit.grossProfit),
            note: profit.grossProfit === null ? "Not calculated: some sold items have no cost price." : `Product revenue minus product cost (${profit.grossMarginPercent ?? 0}% margin).`,
          },
          { key: "deliveryFees", label: "Delivery fees (delivered orders)", value: taka(profit.deliveryFees), note: "Charged to customers; courier costs are not recorded." },
          { key: "operatingExpenses", label: "Operating expenses", value: null, note: "Not recorded in the system." },
          { key: "netProfit", label: "Net profit", value: null, note: "Not calculated: operating expenses are not recorded." },
        ],
        costCoverage: { linesSold: profit.linesSold, linesMissingCost: missing },
        available: { grossProfit: profit.grossProfit !== null, netProfit: false },
      };
    },
  }),
];

