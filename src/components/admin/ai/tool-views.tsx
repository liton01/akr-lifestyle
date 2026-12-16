"use client";

import { ArrowDownRight, ArrowUpRight, ExternalLink, Info, MapPin, Package, ShoppingBag } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { SalesByDayChart } from "@/components/admin/charts";
import { Badge } from "@/components/ui/feedback";
import type {
  AnyToolView,
  BusinessSummaryView,
  CategorySalesView,
  InventoryValuationView,
  OrderCountsView,
  OrderDetailView,
  OrderMatchesView,
  OrderRow,
  OrdersView,
  PaymentsView,
  ProfitView,
  SalesComparisonView,
  SalesSummaryData,
  SalesView,
  StockHistoryView,
  StockRow,
  StockView,
  TopCustomersView,
  TopProductsView,
} from "@/lib/ai/types";
import { cn } from "@/lib/utils";
import { ApprovalCard } from "./approval-card";
import { humanize, STATUS_TONE, taka, useAiChat } from "./chat-context";

// ─── Building blocks ─────────────────────────────────────────────────────────

function Card({ title, subtitle, children, action }: { title: string; subtitle?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-white text-sm shadow-sm">
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-2.5">
        <div className="min-w-0">
          <h3 className="font-semibold text-ink">{title}</h3>
          {subtitle ? <p className="text-xs text-muted">{subtitle}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function StatusBadge({ value }: { value: string }) {
  return <Badge tone={STATUS_TONE[value] ?? "neutral"}>{humanize(value)}</Badge>;
}

function Mini({ label, value, tone, hint }: { label: string; value: ReactNode; tone?: "success" | "danger" | "warning"; hint?: string }) {
  return (
    <div className="rounded-lg border border-line bg-ivory/40 px-3 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted">{label}</p>
      <p className={cn("mt-0.5 text-base font-semibold tabular-nums text-ink", tone === "success" && "text-success", tone === "danger" && "text-danger", tone === "warning" && "text-warning")}>{value}</p>
      {hint ? <p className="text-[11px] text-muted">{hint}</p> : null}
    </div>
  );
}

function TableWrap({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto">{children}</div>;
}

const th = "whitespace-nowrap px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted";
const td = "whitespace-nowrap px-3 py-2 align-middle";

function Thumb({ src, alt }: { src: string | null; alt: string }) {
  return (
    <span className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-md bg-pearl text-gold-deep">
      {src ? <Image src={src} alt={alt} fill sizes="80px" className="object-cover" /> : <ShoppingBag className="h-4 w-4" aria-hidden="true" />}
    </span>
  );
}

function periodText(p?: { label: string; from: string; to: string }) {
  if (!p) return undefined;
  return p.from === p.to ? `${p.label} · ${p.from}` : `${p.label} · ${p.from} to ${p.to}`;
}

function ActionButton({ children, onClick, tone = "default" }: { children: ReactNode; onClick: () => void; tone?: "default" | "danger" | "gold" }) {
  const { busy } = useAiChat();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={cn(
        "h-7 rounded-md border px-2 text-xs font-medium transition-colors disabled:opacity-50",
        tone === "gold" ? "border-gold bg-gold/15 text-gold-deep hover:bg-gold hover:text-onyx" : tone === "danger" ? "border-danger/30 text-danger hover:bg-danger/10" : "border-line text-ink hover:border-ink",
      )}
    >
      {children}
    </button>
  );
}

// ─── Orders ──────────────────────────────────────────────────────────────────

const NEXT_LABEL: Record<string, string> = { CONFIRMED: "Confirm", PROCESSING: "Process", PACKED: "Mark packed", SHIPPED: "Mark shipped", DELIVERED: "Mark delivered" };

function OrderActions({ order }: { order: OrderRow }) {
  const { send, canUpdateOrders } = useAiChat();
  const forward = order.nextStatuses.filter((s) => s !== "CANCELLED" && s !== "RETURNED");
  return (
    <div className="flex gap-1">
      <ActionButton onClick={() => send(`Show details of order ${order.orderNumber}`)}>Details</ActionButton>
      {canUpdateOrders
        ? forward.slice(0, 1).map((status) => (
            <ActionButton key={status} tone="gold" onClick={() => send(status === "CONFIRMED" ? `Confirm order ${order.orderNumber}` : status === "PROCESSING" ? `Process order ${order.orderNumber}` : `Mark order ${order.orderNumber} as ${status}`)}>
              {NEXT_LABEL[status] ?? humanize(status)}
            </ActionButton>
          ))
        : null}
      {canUpdateOrders && order.nextStatuses.includes("CANCELLED") ? (
        <ActionButton tone="danger" onClick={() => send(`Cancel order ${order.orderNumber}`)}>
          Cancel
        </ActionButton>
      ) : null}
    </div>
  );
}

function OrdersTable({ view }: { view: OrdersView }) {
  const { onNavigate } = useAiChat();
  return (
    <Card title={view.title} subtitle={`${view.total} order${view.total === 1 ? "" : "s"}${view.truncated ? `, showing ${view.rows.length}` : ""}${view.period ? ` · ${periodText(view.period)}` : ""}`}>
      {view.rows.length === 0 ? (
        <p className="px-4 py-4 text-muted">No orders found.</p>
      ) : (
        <TableWrap>
          <table className="w-full text-[13px]">
            <thead className="bg-ivory/60">
              <tr>
                <th className={th}>Order</th>
                <th className={th}>Customer</th>
                <th className={th}>Date</th>
                <th className={cn(th, "text-right")}>Total</th>
                <th className={th}>Payment</th>
                <th className={th}>Status</th>
                <th className={th}>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {view.rows.map((o) => (
                <tr key={o.id} className="hover:bg-ivory/40">
                  <td className={td}>
                    <Link href={o.adminUrl} onClick={onNavigate} className="font-mono text-xs font-semibold text-ink hover:text-gold-deep">
                      {o.orderNumber}
                    </Link>
                  </td>
                  <td className={td}>
                    <span className="block max-w-[10rem] truncate">{o.customerName}</span>
                    <span className="block text-[11px] text-muted">{o.customerPhone}</span>
                  </td>
                  <td className={cn(td, "text-xs text-charcoal")}>{o.placedAtLabel}</td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{taka(o.total)}</td>
                  <td className={td}>
                    <span className="flex flex-col items-start gap-0.5">
                      <StatusBadge value={o.paymentStatus} />
                      <span className="text-[10px] uppercase tracking-wide text-muted">{o.paymentMethod === "COD" ? "Cash on delivery" : "Online"}</span>
                    </span>
                  </td>
                  <td className={td}>
                    <StatusBadge value={o.status} />
                  </td>
                  <td className={td}>
                    <OrderActions order={o} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function OrderMatches({ view }: { view: OrderMatchesView }) {
  const { send } = useAiChat();
  return (
    <Card title={`Several orders match “${view.query}”`} subtitle="Pick the one you mean">
      <ul className="divide-y divide-line">
        {view.rows.map((o) => (
          <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2">
            <span>
              <span className="font-mono text-xs font-semibold">{o.orderNumber}</span>
              <span className="ml-2 text-xs text-muted">
                {o.customerName} · {taka(o.total)}
              </span>
            </span>
            <ActionButton onClick={() => send(`Show details of order ${o.orderNumber}`)}>Open</ActionButton>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function OrderDetail({ view }: { view: OrderDetailView }) {
  const o = view.order;
  const { onNavigate } = useAiChat();
  return (
    <Card
      title={`Order ${o.orderNumber}`}
      subtitle={o.placedAtLabel}
      action={
        <Link href={o.adminUrl} onClick={onNavigate} className="inline-flex items-center gap-1 text-xs text-muted hover:text-gold-deep">
          Admin <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </Link>
      }
    >
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
        <StatusBadge value={o.status} />
        <StatusBadge value={o.paymentStatus} />
        <Badge tone="neutral">{o.paymentMethod === "COD" ? "Cash on delivery" : "Online payment"}</Badge>
      </div>
      <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Customer</p>
          <p className="font-medium">{o.customerName}</p>
          <p className="text-xs text-muted">
            {o.customerPhone}
            {o.customerEmail ? ` · ${o.customerEmail}` : ""}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Delivery</p>
          <p className="flex items-start gap-1 text-xs text-charcoal">
            <MapPin className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            {o.shippingAddress}
          </p>
          {o.courierName || o.trackingNumber ? <p className="text-xs text-muted">{[o.courierName, o.trackingNumber].filter(Boolean).join(" · ")}</p> : null}
        </div>
      </div>
      <ul className="divide-y divide-line border-y border-line">
        {o.items.map((item, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-2">
            <Thumb src={item.imageUrl} alt={item.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{item.name}</span>
              <span className="block text-xs text-muted">
                {[item.variant, item.sku, `${item.quantity} × ${taka(item.unitPrice)}`, item.returned ? `${item.returned} returned` : null].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="font-semibold tabular-nums">{taka(item.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <dl className="space-y-1 px-4 py-3 text-[13px]">
        {[
          ["Subtotal", taka(o.subtotal)],
          ...(o.discount ? [["Discount", `−${taka(o.discount)}`]] : []),
          ["Delivery", o.deliveryFee ? taka(o.deliveryFee) : "Free"],
          ["Total", taka(o.total)],
          ["Paid", taka(o.paidAmount)],
          ...(o.refundedAmount ? [["Refunded", taka(o.refundedAmount)]] : []),
        ].map(([label, value]) => (
          <div key={label} className={cn("flex justify-between", label === "Total" && "font-semibold")}>
            <dt className="text-muted">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {o.history.length ? (
        <ol className="space-y-1 border-t border-line px-4 py-3 text-xs">
          {o.history.map((h, i) => (
            <li key={i} className="flex flex-wrap gap-x-2">
              <span className="font-medium">{humanize(h.to)}</span>
              <span className="text-muted">
                {h.at} · {h.by}
                {h.note ? ` · ${h.note}` : ""}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="border-t border-line px-4 py-2.5">
        <OrderActions order={o} />
      </div>
    </Card>
  );
}

function OrderCounts({ view }: { view: OrderCountsView }) {
  const max = Math.max(1, ...view.counts.map((c) => c.count));
  return (
    <Card title={view.title} subtitle={`${view.total} orders`}>
      <ul className="space-y-1.5 px-4 py-3">
        {view.counts.map((c) => (
          <li key={c.status} className="grid grid-cols-[6.5rem,1fr,2.5rem] items-center gap-2 text-[13px]">
            <span>{humanize(c.status)}</span>
            <span className="h-2 rounded-full bg-ivory">
              <span className="block h-2 rounded-full bg-gradient-to-r from-gold to-gold-dark" style={{ width: `${(c.count / max) * 100}%` }} />
            </span>
            <span className="text-right font-semibold tabular-nums">{c.count}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ─── Inventory ───────────────────────────────────────────────────────────────

const STOCK_TONE = { in: "success", low: "warning", out: "danger" } as const;
const STOCK_LABEL = { in: "In stock", low: "Low stock", out: "Out of stock" } as const;

function StockTable({ rows, velocity }: { rows: StockRow[]; velocity: boolean }) {
  const { onNavigate } = useAiChat();
  const suggested = rows.some((r) => r.suggestedReorder !== undefined);
  return (
    <TableWrap>
      <table className="w-full text-[13px]">
        <thead className="bg-ivory/60">
          <tr>
            <th className={th}>Product</th>
            <th className={th}>SKU</th>
            <th className={cn(th, "text-right")}>Available</th>
            <th className={cn(th, "text-right")} title="In orders not shipped yet">
              Committed
            </th>
            <th className={cn(th, "text-right")}>On hand</th>
            <th className={cn(th, "text-right")}>Reorder at</th>
            <th className={th}>Status</th>
            {velocity ? <th className={cn(th, "text-right")}>Sold</th> : null}
            {velocity ? <th className={cn(th, "text-right")}>Days left</th> : null}
            {suggested ? <th className={cn(th, "text-right")}>Suggested</th> : null}
            <th className={th}>Location</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.variantId} className="hover:bg-ivory/40">
              <td className={td}>
                <span className="flex items-center gap-2">
                  <Thumb src={r.imageUrl} alt={r.productName} />
                  <span className="min-w-0">
                    <Link href={r.adminUrl} onClick={onNavigate} className="block max-w-[12rem] truncate font-medium hover:text-gold-deep">
                      {r.productName}
                    </Link>
                    {r.variantName ? <span className="block text-[11px] text-muted">{r.variantName}</span> : null}
                  </span>
                </span>
              </td>
              <td className={cn(td, "font-mono text-xs")}>{r.sku}</td>
              <td className={cn(td, "text-right font-semibold tabular-nums")}>{r.available}</td>
              <td className={cn(td, "text-right tabular-nums text-charcoal")}>{r.committed}</td>
              <td className={cn(td, "text-right tabular-nums text-charcoal")}>{r.onHand}</td>
              <td className={cn(td, "text-right tabular-nums text-charcoal")}>{r.reorderLevel}</td>
              <td className={td}>
                <Badge tone={STOCK_TONE[r.state]}>{STOCK_LABEL[r.state]}</Badge>
              </td>
              {velocity ? <td className={cn(td, "text-right tabular-nums")}>{r.unitsSold ?? 0}</td> : null}
              {velocity ? <td className={cn(td, "text-right tabular-nums")}>{r.daysOfCover === null || r.daysOfCover === undefined ? "—" : r.daysOfCover}</td> : null}
              {suggested ? <td className={cn(td, "text-right font-semibold tabular-nums text-gold-deep")}>{r.suggestedReorder ?? 0}</td> : null}
              <td className={cn(td, "text-xs text-muted")}>{r.location}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function StockCard({ view }: { view: StockView }) {
  const velocity = view.rows.some((r) => r.unitsSold !== undefined);
  return (
    <Card title={view.title} subtitle={`${view.total} SKU${view.total === 1 ? "" : "s"}${view.truncated ? `, showing ${view.rows.length}` : ""}${view.period ? ` · ${periodText(view.period)}` : ""}`}>
      {view.rows.length === 0 ? <p className="px-4 py-4 text-muted">Nothing to show.</p> : <StockTable rows={view.rows} velocity={velocity} />}
      {view.note ? (
        <p className="flex gap-1.5 border-t border-line px-4 py-2 text-xs text-muted">
          <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          {view.note}
        </p>
      ) : null}
    </Card>
  );
}

function StockHistory({ view }: { view: StockHistoryView }) {
  return (
    <Card title={view.title} subtitle={`${view.total} movement${view.total === 1 ? "" : "s"}`}>
      {view.rows.length === 0 ? (
        <p className="px-4 py-4 text-muted">No stock movements.</p>
      ) : (
        <TableWrap>
          <table className="w-full text-[13px]">
            <thead className="bg-ivory/60">
              <tr>
                <th className={th}>When</th>
                <th className={th}>SKU</th>
                <th className={th}>Type</th>
                <th className={cn(th, "text-right")}>Change</th>
                <th className={cn(th, "text-right")}>Stock</th>
                <th className={th}>Reference / reason</th>
                <th className={th}>By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {view.rows.map((m, i) => (
                <tr key={i}>
                  <td className={cn(td, "text-xs")}>{m.at}</td>
                  <td className={cn(td, "font-mono text-xs")}>{m.sku}</td>
                  <td className={cn(td, "text-xs")}>{humanize(m.type)}</td>
                  <td className={cn(td, "text-right font-semibold tabular-nums", m.change > 0 ? "text-success" : "text-danger")}>{m.change > 0 ? `+${m.change}` : m.change}</td>
                  <td className={cn(td, "text-right tabular-nums text-muted")}>
                    {m.before} → {m.after}
                  </td>
                  <td className={cn(td, "max-w-[14rem] truncate text-xs text-charcoal")}>{m.reference ?? m.reason ?? "—"}</td>
                  <td className={cn(td, "text-xs text-muted")}>{m.by}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function Valuation({ view }: { view: InventoryValuationView }) {
  return (
    <Card title={view.lists ? "Inventory report" : "Inventory valuation"} subtitle={`${view.skuCount} active SKUs · ${view.location}`}>
      <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
        <Mini label="Stock value (price)" value={taka(view.retailValue)} />
        <Mini label="Stock value (cost)" value={view.costValue === null ? "Hidden" : taka(view.costValue)} hint={view.costValue === null ? "Needs cost access" : undefined} />
        <Mini label="Units available" value={view.totalUnits.toLocaleString("en-IN")} />
        <Mini label="Units committed" value={view.committedUnits.toLocaleString("en-IN")} hint="In unshipped orders" />
        <Mini label="In stock" value={view.inStock} tone="success" />
        <Mini label="Low stock" value={view.lowStock} tone={view.lowStock ? "warning" : undefined} />
        <Mini label="Out of stock" value={view.outOfStock} tone={view.outOfStock ? "danger" : undefined} />
      </div>
      {view.lists?.map((list) => (
        <div key={list.title} className="border-t border-line">
          <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wider text-muted">
            {list.title} ({list.total})
          </p>
          {list.rows.length ? <StockTable rows={list.rows} velocity={false} /> : <p className="px-4 pb-3 text-muted">None.</p>}
        </div>
      ))}
    </Card>
  );
}

// ─── Sales and finance ───────────────────────────────────────────────────────

function SalesGrid({ s }: { s: SalesSummaryData }) {
  return (
    <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
      <Mini label="Gross sales" value={taka(s.grossSales)} hint={`${s.ordersPlaced} order${s.ordersPlaced === 1 ? "" : "s"} placed`} />
      <Mini label="Average order" value={taka(s.averageOrderValue)} />
      <Mini label="Completed sales" value={taka(s.completedSales)} hint={`${s.completedOrders} delivered`} />
      <Mini label="Net sales" value={taka(s.netSales)} tone="success" hint="Completed − refunds" />
      <Mini label="Refunds" value={taka(s.refunds)} tone={s.refunds ? "warning" : undefined} />
      <Mini label="Cancelled" value={s.cancelledOrders} hint={taka(s.cancelledValue)} tone={s.cancelledOrders ? "danger" : undefined} />
    </div>
  );
}

function Sales({ view }: { view: SalesView }) {
  return (
    <Card title={view.title} subtitle={periodText(view.period)}>
      <SalesGrid s={view.summary} />
      {view.trend && view.trend.length > 1 ? (
        <div className="border-t border-line px-3 py-3">
          <SalesByDayChart points={view.trend.map((t) => ({ day: t.day, gross: Math.round(t.gross * 100) }))} />
        </div>
      ) : null}
      {view.topProducts?.length ? (
        <div className="border-t border-line">
          <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wider text-muted">Best sellers</p>
          <SimpleTable head={["Product", "Units", "Revenue"]} rows={view.topProducts.map((p) => [p.productName, p.units, taka(p.revenue)])} />
        </div>
      ) : null}
      {view.paymentMethods?.length ? (
        <div className="border-t border-line">
          <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wider text-muted">By payment method</p>
          <SimpleTable head={["Method", "Orders", "Total"]} rows={view.paymentMethods.map((m) => [m.method === "COD" ? "Cash on delivery" : "Online (SSLCommerz)", m.orders, taka(m.total)])} />
        </div>
      ) : null}
    </Card>
  );
}

function SimpleTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <TableWrap>
      <table className="w-full text-[13px]">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={h} className={cn(th, i > 0 && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c} className={cn(td, c > 0 && "text-right tabular-nums", c === 0 && "max-w-[16rem] truncate")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function Comparison({ view }: { view: SalesComparisonView }) {
  const money = (metric: string) => !metric.toLowerCase().includes("orders");
  return (
    <Card title="Sales comparison" subtitle={`${periodText(view.current.period)} vs ${periodText(view.previous.period)}`}>
      <TableWrap>
        <table className="w-full text-[13px]">
          <thead className="bg-ivory/60">
            <tr>
              <th className={th}>Metric</th>
              <th className={cn(th, "text-right")}>Current</th>
              <th className={cn(th, "text-right")}>Previous</th>
              <th className={cn(th, "text-right")}>Change</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {view.changes.map((c) => {
              const up = (c.changePercent ?? 0) > 0;
              const bad = c.metric === "Refunds" || c.metric === "Cancelled orders" ? up : !up && (c.changePercent ?? 0) < 0;
              return (
                <tr key={c.metric}>
                  <td className={td}>{c.metric}</td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{money(c.metric) ? taka(c.current) : c.current}</td>
                  <td className={cn(td, "text-right tabular-nums text-muted")}>{money(c.metric) ? taka(c.previous) : c.previous}</td>
                  <td className={cn(td, "text-right tabular-nums", c.changePercent === null ? "text-muted" : bad ? "text-danger" : c.changePercent === 0 ? "text-muted" : "text-success")}>
                    {c.changePercent === null ? (
                      "new"
                    ) : (
                      <span className="inline-flex items-center gap-0.5">
                        {up ? <ArrowUpRight className="h-3 w-3" aria-hidden="true" /> : c.changePercent < 0 ? <ArrowDownRight className="h-3 w-3" aria-hidden="true" /> : null}
                        {Math.abs(c.changePercent)}%
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Card>
  );
}

function Payments({ view }: { view: PaymentsView }) {
  return (
    <Card title="Payments" subtitle={periodText(view.period)}>
      <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
        <Mini label="Collected" value={taka(view.collectedTotal)} tone="success" hint="Confirmed in the period" />
        <Mini label="Refunds" value={taka(view.refunds)} tone={view.refunds ? "warning" : undefined} />
        <Mini label="Outstanding now" value={taka(view.outstandingTotal)} tone={view.outstandingTotal ? "warning" : undefined} hint={`${view.outstandingOrders} open order${view.outstandingOrders === 1 ? "" : "s"}`} />
      </div>
      {view.collected.length ? <SimpleTable head={["Collected by", "Payments", "Amount"]} rows={view.collected.map((c) => [c.method === "COD" ? "Cash on delivery" : "Online", c.payments, taka(c.amount)])} /> : null}
      {view.outstanding.length ? (
        <div className="border-t border-line">
          <SimpleTable head={["Outstanding", "Orders", "Amount"]} rows={view.outstanding.map((o) => [`${o.method === "COD" ? "Cash on delivery" : "Online"} · ${humanize(o.paymentStatus)}`, o.orders, taka(o.amount)])} />
        </div>
      ) : null}
    </Card>
  );
}

function Profit({ view }: { view: ProfitView }) {
  return (
    <Card title="Profit and loss" subtitle={periodText(view.period)}>
      <dl className="divide-y divide-line">
        {view.lines.map((l) => (
          <div key={l.key} className={cn("grid grid-cols-[1fr,auto] gap-x-4 px-4 py-2", (l.key === "grossProfit" || l.key === "netProfit") && "bg-ivory/50")}>
            <dt className={cn("text-[13px]", l.key === "grossProfit" || l.key === "netProfit" ? "font-semibold" : "text-ink")}>{l.label}</dt>
            <dd className={cn("text-right text-[13px] font-semibold tabular-nums", l.value === null && "font-normal text-muted")}>{l.value === null ? "Not available" : taka(l.value)}</dd>
            <p className="col-span-2 text-[11px] text-muted">{l.note}</p>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function TopProducts({ view }: { view: TopProductsView }) {
  return (
    <Card title="Best-selling products" subtitle={periodText(view.period)}>
      {view.rows.length ? <SimpleTable head={["Product", "Units sold", "Revenue"]} rows={view.rows.map((r) => [r.productName, r.units, taka(r.revenue)])} /> : <p className="px-4 py-4 text-muted">No sales in this period.</p>}
    </Card>
  );
}

function TopCustomers({ view }: { view: TopCustomersView }) {
  return (
    <Card title="Top customers" subtitle={periodText(view.period)}>
      {view.rows.length ? (
        <SimpleTable head={["Customer", "Orders", "Spent", "Last order"]} rows={view.rows.map((r) => [`${r.name}${r.isGuest ? " (guest)" : ""} · ${r.phone}`, r.orders, taka(r.spent), r.lastOrder])} />
      ) : (
        <p className="px-4 py-4 text-muted">No customers in this period.</p>
      )}
    </Card>
  );
}

function CategorySales({ view }: { view: CategorySalesView }) {
  const max = Math.max(1, ...view.rows.map((r) => r.revenue));
  return (
    <Card title="Sales by category" subtitle={periodText(view.period)}>
      {view.rows.length === 0 ? (
        <p className="px-4 py-4 text-muted">No sales in this period.</p>
      ) : (
        <ul className="space-y-2 px-4 py-3">
          {view.rows.map((r) => (
            <li key={`${r.category}-${r.parent}`} className="text-[13px]">
              <div className="flex justify-between gap-2">
                <span className="truncate">
                  {r.category}
                  {r.parent ? <span className="text-muted"> · {r.parent}</span> : null}
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{taka(r.revenue)}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-ivory">
                <div className="h-1.5 rounded-full bg-gradient-to-r from-gold to-gold-dark" style={{ width: `${(r.revenue / max) * 100}%` }} />
              </div>
              <p className="text-[11px] text-muted">
                {r.units} unit{r.units === 1 ? "" : "s"} · {r.orders} order{r.orders === 1 ? "" : "s"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function BusinessSummary({ view }: { view: BusinessSummaryView }) {
  const count = (status: string) => view.orderCounts.find((c) => c.status === status)?.count ?? 0;
  return (
    <Card title="Business summary" subtitle="Live snapshot">
      <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
        {view.today ? <Mini label="Sales today" value={taka(view.today.grossSales)} hint={`${view.today.ordersPlaced} orders`} /> : null}
        {view.month ? <Mini label="Sales this month" value={taka(view.month.grossSales)} hint={`${view.month.ordersPlaced} orders`} /> : null}
        <Mini label="Pending orders" value={count("PENDING")} tone={count("PENDING") ? "warning" : undefined} />
        <Mini label="To ship" value={count("CONFIRMED") + count("PROCESSING") + count("PACKED")} />
        <Mini label="In transit" value={count("SHIPPED")} />
        <Mini label="Low / out of stock" value={`${view.stock.lowStock} / ${view.stock.outOfStock}`} tone={view.stock.outOfStock ? "danger" : view.stock.lowStock ? "warning" : undefined} />
        <Mini label="Active products" value={view.catalog.activeProducts} />
        {view.catalog.customers !== null ? <Mini label="Customers" value={view.catalog.customers} /> : null}
      </div>
      {view.lowStock.length ? (
        <div className="border-t border-line">
          <SimpleTable head={["Low stock", "SKU", "Available", "Reorder at"]} rows={view.lowStock.map((r) => [r.productName, <span key="s" className="font-mono text-xs">{r.sku}</span>, r.quantity, r.reorderLevel])} />
        </div>
      ) : null}
      <p className="flex gap-1.5 border-t border-line px-4 py-2 text-xs text-muted">
        <Package className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
        {view.purchases.note}
      </p>
    </Card>
  );
}

// ─── Dispatcher ──────────────────────────────────────────────────────────────

export function ToolView({ data }: { data: AnyToolView }) {
  switch (data.view) {
    case "orders":
      return <OrdersTable view={data} />;
    case "orderMatches":
      return <OrderMatches view={data} />;
    case "orderDetail":
      return <OrderDetail view={data} />;
    case "orderCounts":
      return <OrderCounts view={data} />;
    case "stock":
      return <StockCard view={data} />;
    case "stockHistory":
      return <StockHistory view={data} />;
    case "valuation":
      return <Valuation view={data} />;
    case "sales":
      return <Sales view={data} />;
    case "salesComparison":
      return <Comparison view={data} />;
    case "topProducts":
      return <TopProducts view={data} />;
    case "topCustomers":
      return <TopCustomers view={data} />;
    case "categorySales":
      return <CategorySales view={data} />;
    case "payments":
      return <Payments view={data} />;
    case "profit":
      return <Profit view={data} />;
    case "businessSummary":
      return <BusinessSummary view={data} />;
    case "approval":
      return <ApprovalCard view={data} />;
    default:
      return null;
  }
}
