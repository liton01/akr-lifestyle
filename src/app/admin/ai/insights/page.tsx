import { ArrowDownRight, ArrowUpRight, Package, Sparkles } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SalesByDayChart } from "@/components/admin/charts";
import { Panel, StatCard } from "@/components/admin/ui";
import { Badge } from "@/components/ui/feedback";
import { formatBDT } from "@/lib/money";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { previousPeriod, resolveAiPeriod } from "@/server/ai/format";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { paymentCollection, salesByCategory, stockVelocity, suggestedReorderQuantity } from "@/server/services/analytics";
import { inventorySummary } from "@/server/services/inventory";
import { dailyTrend, salesSummary, topProducts } from "@/server/services/reports";

export const metadata = { title: "Business insights" };

function AskLink({ q }: { q: string }) {
  return (
    <Link href={`/admin/ai/chat?q=${encodeURIComponent(q)}`} className="inline-flex items-center gap-1 rounded-full border border-gold/40 px-3 py-1 text-xs font-medium text-gold-deep hover:bg-gold/10">
      <Sparkles className="h-3 w-3" aria-hidden="true" />
      Ask AKR AI
    </Link>
  );
}

function Change({ current, previous, invert = false }: { current: number; previous: number; invert?: boolean }) {
  if (previous === 0) return <span className="text-xs text-muted">{current === 0 ? "no change" : "new"}</span>;
  const pct = Math.round(((current - previous) / previous) * 1000) / 10;
  const good = invert ? pct < 0 : pct > 0;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", pct === 0 ? "text-muted" : good ? "text-success" : "text-danger")}>
      {pct > 0 ? <ArrowUpRight className="h-3 w-3" aria-hidden="true" /> : pct < 0 ? <ArrowDownRight className="h-3 w-3" aria-hidden="true" /> : null}
      {Math.abs(pct)}% vs last month
    </span>
  );
}

function List({ rows, empty }: { rows: { key: string; label: ReactNode; value: ReactNode; sub?: ReactNode }[]; empty: string }) {
  if (rows.length === 0) return <p className="py-4 text-sm text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.key} className="flex items-center justify-between gap-3 py-2 text-sm">
          <span className="min-w-0">
            <span className="block truncate font-medium text-ink">{r.label}</span>
            {r.sub ? <span className="block text-xs text-muted">{r.sub}</span> : null}
          </span>
          <span className="shrink-0 text-right font-semibold tabular-nums">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function AiInsightsPage() {
  const user = await requireStaffPage("ai:use", "/admin/ai/insights");
  const settings = await getSettings();
  const tz = settings.general.timeZone || "Asia/Dhaka";
  const now = new Date();
  const last30 = resolveAiPeriod({ period: "last30Days" }, tz, now);
  const thisMonth = resolveAiPeriod({ period: "thisMonth" }, tz, now);
  const sameDaysLastMonth = previousPeriod(thisMonth, tz);
  const seeSales = can(user.role, "dashboard:view-sales");
  const seeReports = can(user.role, "reports:view");
  const seeStock = can(user.role, "inventory:read");

  const [trend, monthNow, monthBefore, best, categories, payments, stock, restock, fast, slow] = await Promise.all([
    seeSales ? dailyTrend(prisma, last30.from, last30.to, tz) : null,
    seeSales ? salesSummary(prisma, thisMonth.from, thisMonth.to) : null,
    seeSales ? salesSummary(prisma, sameDaysLastMonth.from, sameDaysLastMonth.to) : null,
    seeReports ? topProducts(prisma, last30.from, last30.to, 6) : null,
    seeReports ? salesByCategory(prisma, last30.from, last30.to) : null,
    seeReports ? paymentCollection(prisma, thisMonth.from, thisMonth.to) : null,
    seeStock ? inventorySummary(prisma) : null,
    seeStock ? stockVelocity(prisma, { from: last30.from, to: last30.to, mode: "restock", take: 6 }) : null,
    seeStock ? stockVelocity(prisma, { from: last30.from, to: last30.to, mode: "fast", take: 5 }) : null,
    seeStock ? stockVelocity(prisma, { from: last30.from, to: last30.to, mode: "slow", take: 5 }) : null,
  ]);

  const maxCategory = Math.max(1, ...(categories ?? []).map((c) => c.revenue));
  const cancellationRate = monthNow && monthNow.ordersPlaced + monthNow.cancelledOrders > 0 ? Math.round((monthNow.cancelledOrders / (monthNow.ordersPlaced + monthNow.cancelledOrders)) * 1000) / 10 : 0;

  return (
    <div className="space-y-6">
      {monthNow && monthBefore ? (
        <section aria-label="Business performance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Gross sales this month" value={formatBDT(monthNow.grossSales)} hint={<Change current={monthNow.grossSales} previous={monthBefore.grossSales} />} />
          <StatCard label="Net sales this month" value={formatBDT(monthNow.netSales)} hint={<Change current={monthNow.netSales} previous={monthBefore.netSales} />} />
          <StatCard label="Average order" value={formatBDT(monthNow.averageOrderValue)} hint={<Change current={monthNow.averageOrderValue} previous={monthBefore.averageOrderValue} />} />
          <StatCard label="Cancellation rate" value={`${cancellationRate}%`} hint={`${monthNow.cancelledOrders} cancelled this month`} tone={cancellationRate > 15 ? "warning" : undefined} />
        </section>
      ) : null}

      {trend ? (
        <Panel title="Sales trend" description="Gross sales per day, last 30 days" actions={<AskLink q="Compare this month with last month and explain the trend" />}>
          <SalesByDayChart points={trend.map((t) => ({ day: t.day, gross: t.gross }))} />
        </Panel>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {best ? (
          <Panel title="Best-selling products" description="Units sold, last 30 days" actions={<AskLink q="Show best-selling products for the last 30 days" />}>
            <List empty="No sales in the last 30 days." rows={best.map((b) => ({ key: `${b.productId}-${b.productName}`, label: b.productName, value: `${b.quantity} sold`, sub: formatBDT(b.revenue) }))} />
          </Panel>
        ) : null}
        {categories ? (
          <Panel title="Sales by category" description="Item revenue, last 30 days" actions={<AskLink q="Show sales by category for the last 30 days" />}>
            {categories.length === 0 ? (
              <p className="py-4 text-sm text-muted">No sales in the last 30 days.</p>
            ) : (
              <ul className="space-y-2.5">
                {categories.slice(0, 8).map((c) => (
                  <li key={`${c.categoryId}`} className="text-sm">
                    <div className="flex justify-between gap-2">
                      <span className="truncate">
                        {c.categoryName}
                        {c.parentName ? <span className="text-muted"> · {c.parentName}</span> : null}
                      </span>
                      <span className="font-semibold tabular-nums">{formatBDT(c.revenue)}</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-ivory">
                      <div className="h-1.5 rounded-full bg-gradient-to-r from-gold to-gold-dark" style={{ width: `${(c.revenue / maxCategory) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ) : null}
      </div>

      {stock ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Panel title="Inventory health" actions={<AskLink q="Show the inventory report" />}>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {[
                ["Active SKUs", stock.skuCount],
                ["Units available", stock.totalUnits.toLocaleString("en-IN")],
                ["Low stock", stock.lowStock],
                ["Out of stock", stock.outOfStock],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-line bg-ivory/40 px-3 py-2">
                  <dt className="text-[11px] uppercase tracking-wider text-muted">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-muted">Stock value at selling price: <span className="font-semibold text-ink">{formatBDT(stock.retailValue)}</span></p>
          </Panel>
          <Panel title="Needs restocking" description="Low/out of stock or under 30 days of cover" actions={<AskLink q="Which products need restocking?" />}>
            <List
              empty="Nothing needs restocking right now."
              rows={(restock ?? []).map((r) => ({
                key: r.variantId,
                label: r.productName,
                sub: (
                  <span className="flex items-center gap-1.5">
                    <span className="font-mono">{r.sku}</span>
                    <Badge tone={r.state === "out" ? "danger" : r.state === "low" ? "warning" : "neutral"}>{r.quantity} left</Badge>
                  </span>
                ),
                value: <span className="text-gold-deep">+{suggestedReorderQuantity(r)}</span>,
              }))}
            />
          </Panel>
          <Panel title="Fast and slow movers" description="Units sold, last 30 days" actions={<AskLink q="Which products are selling quickly, and which are slow?" />}>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-success">Fast</p>
            <List empty="No sales yet." rows={(fast ?? []).map((r) => ({ key: r.variantId, label: r.productName, value: `${r.unitsSold} sold`, sub: r.daysOfCover !== null ? `${r.daysOfCover} days of stock` : undefined }))} />
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-warning">Slow</p>
            <List empty="Nothing in stock." rows={(slow ?? []).map((r) => ({ key: r.variantId, label: r.productName, value: `${r.unitsSold} sold`, sub: `${r.quantity} in stock` }))} />
          </Panel>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {payments ? (
          <Panel title="Payments this month" actions={<AskLink q="Show collected and outstanding payments this month" />}>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg border border-line bg-ivory/40 px-3 py-2">
                <dt className="text-[11px] uppercase tracking-wider text-muted">Collected</dt>
                <dd className="text-lg font-semibold tabular-nums text-success">{formatBDT(payments.collectedTotal)}</dd>
              </div>
              <div className="rounded-lg border border-line bg-ivory/40 px-3 py-2">
                <dt className="text-[11px] uppercase tracking-wider text-muted">Outstanding now</dt>
                <dd className="text-lg font-semibold tabular-nums text-warning">{formatBDT(payments.outstandingTotal)}</dd>
                <dd className="text-xs text-muted">{payments.outstandingOrders} open orders</dd>
              </div>
            </dl>
          </Panel>
        ) : null}
        <Panel title="Purchase insights">
          <p className="flex items-start gap-2 text-sm text-muted">
            <Package className="mt-0.5 h-4 w-4 shrink-0 text-gold-deep" aria-hidden="true" />
            Purchases, suppliers and supplier payments aren&apos;t recorded in AKR Lifestyle yet, so there&apos;s nothing to analyse. Restock suggestions above are based on sales and stock only.
          </p>
        </Panel>
      </div>
    </div>
  );
}
