import { ArrowRight, MessageSquare } from "lucide-react";
import Link from "next/link";
import { AI_SUGGESTION_GROUPS } from "@/components/admin/ai/suggestions";
import { Panel, StatCard, Table, Td, Th, EmptyRow } from "@/components/admin/ui";
import { Badge } from "@/components/ui/feedback";
import { formatBDT } from "@/lib/money";
import { can, type Permission } from "@/lib/permissions";
import { aiUsageSummary, entityReference, listActivity, TOOL_LABEL } from "@/server/ai/activity";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { startOfMonthInZone, startOfTodayInZone, addDays } from "@/server/services/dates";
import { inventorySummary } from "@/server/services/inventory";
import { salesSummary } from "@/server/services/reports";

export const metadata = { title: "Overview" };

const STATUS_TONE = { RUNNING: "info", SUCCEEDED: "success", FAILED: "danger", DENIED: "warning" } as const;

export default async function AiOverviewPage() {
  const user = await requireStaffPage("ai:use", "/admin/ai");
  const settings = await getSettings();
  const tz = settings.general.timeZone || "Asia/Dhaka";
  const now = new Date();
  const today = startOfTodayInZone(now, tz);
  const tomorrow = addDays(today, 1);
  const month = startOfMonthInZone(now, tz);
  const showSales = can(user.role, "dashboard:view-sales");
  const showOrders = can(user.role, "order:read");
  const showStock = can(user.role, "inventory:read");

  const [todayOrders, pendingOrders, todaySales, monthSales, stock, usage, activity] = await Promise.all([
    showOrders ? prisma.order.count({ where: { createdAt: { gte: today, lt: tomorrow } } }) : Promise.resolve(null),
    showOrders ? prisma.order.count({ where: { status: "PENDING" } }) : Promise.resolve(null),
    showSales ? salesSummary(prisma, today, tomorrow) : Promise.resolve(null),
    showSales ? salesSummary(prisma, month, tomorrow) : Promise.resolve(null),
    showStock ? inventorySummary(prisma) : Promise.resolve(null),
    aiUsageSummary(prisma, user, today),
    listActivity(prisma, user, { page: 1, pageSize: 8 }),
  ]);

  const suggestions = AI_SUGGESTION_GROUPS.flatMap((g) => g.items.filter((i) => can(user.role, i.permission as Permission)).map((i) => ({ ...i, group: g.title }))).slice(0, 9);

  return (
    <div className="space-y-6">
      <section aria-label="Business at a glance" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {todayOrders !== null ? <StatCard label="Today's orders" value={todayOrders} href="/admin/orders" /> : null}
        {pendingOrders !== null ? <StatCard label="Pending orders" value={pendingOrders} tone={pendingOrders ? "warning" : undefined} href="/admin/orders?status=PENDING" /> : null}
        {todaySales ? <StatCard label="Today's sales" value={formatBDT(todaySales.grossSales)} hint={`${todaySales.ordersPlaced} orders`} /> : null}
        {monthSales ? <StatCard label="Monthly sales" value={formatBDT(monthSales.grossSales)} hint={`Net ${formatBDT(monthSales.netSales)}`} /> : null}
        {stock ? <StatCard label="Low stock products" value={stock.lowStock + stock.outOfStock} tone={stock.outOfStock ? "danger" : stock.lowStock ? "warning" : undefined} hint={`${stock.outOfStock} out of stock`} href="/admin/inventory?stock=low" /> : null}
        <StatCard label="Pending purchases" value="—" hint="Purchasing isn't recorded yet" />
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel title="Ask AKR AI" description="Live answers from your store data, in English or বাংলা." className="xl:col-span-2">
          <div className="grid gap-2 sm:grid-cols-3">
            {suggestions.map((s) => (
              <Link
                key={s.prompt}
                href={`/admin/ai/chat?q=${encodeURIComponent(s.prompt)}`}
                className="group flex items-center justify-between gap-2 rounded-xl border border-line bg-white px-3 py-2.5 text-sm transition-colors hover:border-gold hover:bg-gold/5"
              >
                <span>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-gold-deep">{s.group}</span>
                  <span className="font-medium text-ink">{s.label}</span>
                </span>
                <ArrowRight className="h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-gold-deep" aria-hidden="true" />
              </Link>
            ))}
          </div>
          <Link href="/admin/ai/chat" className="mt-4 inline-flex h-10 items-center gap-2 rounded-lg bg-onyx px-4 text-sm font-semibold text-pearl hover:bg-ink-soft">
            <MessageSquare className="h-4 w-4 text-gold" aria-hidden="true" />
            Start a conversation
          </Link>
        </Panel>

        <Panel title="AI usage today" description={can(user.role, "ai:manage") ? "All staff" : "Your activity"}>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {[
              ["Tool calls", usage.toolCalls],
              ["Failed / denied", usage.failed],
              ["Pending approvals", usage.pendingApprovals],
              ["Conversations", usage.conversations],
              ["Tokens in", usage.inputTokens.toLocaleString("en-IN")],
              ["Tokens out", usage.outputTokens.toLocaleString("en-IN")],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-line bg-ivory/40 px-3 py-2">
                <dt className="text-[11px] uppercase tracking-wider text-muted">{label}</dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {usage.pendingApprovals ? (
            <Link href="/admin/ai/approvals" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-gold-deep hover:underline">
              Review pending approvals <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          ) : null}
        </Panel>
      </div>

      <Panel title="Recent AI activity" actions={<Link href="/admin/ai/activity" className="text-sm font-medium text-gold-deep hover:underline">View all</Link>}>
        <Table>
          <thead>
            <tr>
              <Th>When</Th>
              <Th>User</Th>
              <Th>Action</Th>
              <Th>Reference</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {activity.rows.length === 0 ? (
              <EmptyRow colSpan={5}>No AI activity yet.</EmptyRow>
            ) : (
              activity.rows.map((row) => (
                <tr key={row.id}>
                  <Td className="whitespace-nowrap text-xs">{row.createdAt.toLocaleString("en-GB", { timeZone: tz, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</Td>
                  <Td className="text-xs">{row.user?.name ?? "—"}</Td>
                  <Td>{TOOL_LABEL[row.toolName] ?? row.toolName}</Td>
                  <Td className="text-xs text-muted">{entityReference(row.input) ?? "—"}</Td>
                  <Td>
                    <Badge tone={STATUS_TONE[row.status]}>{row.status.charAt(0) + row.status.slice(1).toLowerCase()}</Badge>
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </Table>
      </Panel>
    </div>
  );
}
