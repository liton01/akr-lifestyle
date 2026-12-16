import Link from "next/link";
import { ApprovalCard } from "@/components/admin/ai/approval-card";
import { EmptyRow, Panel, Table, Td, Th } from "@/components/admin/ui";
import { Badge } from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";
import { parsePositiveInt } from "@/lib/utils";
import { ACTION_LABELS, listApprovals, toApprovalView, type ActionType } from "@/server/ai/approvals";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";

export const metadata = { title: "Approval center" };
const PAGE_SIZE = 20;

const TONE: Record<string, "success" | "danger" | "neutral" | "info" | "warning"> = {
  EXECUTED: "success",
  FAILED: "danger",
  REJECTED: "neutral",
  CANCELLED: "neutral",
  EXPIRED: "neutral",
  APPROVED: "info",
  PENDING: "warning",
};

export default async function AiApprovalsPage({ searchParams }: PageProps<"/admin/ai/approvals">) {
  const user = await requireStaffPage("ai:use", "/admin/ai/approvals");
  const page = parsePositiveInt((await searchParams).page, 1, 1000);
  const [pending, history, settings] = await Promise.all([
    listApprovals(prisma, user, { status: "PENDING", page: 1, pageSize: 30 }),
    listApprovals(prisma, user, { status: "DONE", page, pageSize: PAGE_SIZE }),
    getSettings(),
  ]);
  const tz = settings.general.timeZone || "Asia/Dhaka";
  const when = (d: Date) => d.toLocaleString("en-GB", { timeZone: tz, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  return (
    <div className="space-y-6">
      <Panel
        title={`Pending AI actions (${pending.total})`}
        description="Changes AKR AI prepared. Nothing happens until someone with the right permission approves; the order or stock is re-checked first."
      >
        {pending.rows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">No actions are waiting for approval.</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {pending.rows.map((row) => (
              <div key={row.id} className="space-y-1.5">
                <ApprovalCard view={toApprovalView(row)} />
                <p className="px-1 text-xs text-muted">
                  Requested by {row.requestedBy?.name ?? "—"} · {when(row.createdAt)}
                  {row.conversationId && row.requestedById === user.id ? (
                    <>
                      {" · "}
                      <Link href={`/admin/ai/chat/${row.conversationId}`} className="text-gold-deep hover:underline">
                        open conversation
                      </Link>
                    </>
                  ) : null}
                </p>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div>
        <h2 className="mb-3 font-sans text-base font-semibold">Approval history</h2>
        <Table>
          <thead>
            <tr>
              <Th>Requested</Th>
              <Th>Action</Th>
              <Th>Details</Th>
              <Th>Requested by</Th>
              <Th>Decided by</Th>
              <Th>Result</Th>
            </tr>
          </thead>
          <tbody>
            {history.rows.length === 0 ? (
              <EmptyRow colSpan={6}>No decisions yet.</EmptyRow>
            ) : (
              history.rows.map((row) => {
                const view = toApprovalView(row);
                return (
                  <tr key={row.id}>
                    <Td className="whitespace-nowrap text-xs">{when(row.createdAt)}</Td>
                    <Td>{ACTION_LABELS[row.actionType as ActionType] ?? row.actionType}</Td>
                    <Td className="max-w-xs text-xs text-charcoal">
                      <Link href={view.entity.adminUrl} className="font-mono font-semibold text-ink hover:text-gold-deep">
                        {view.entity.label}
                      </Link>
                      <span className="block">{row.summary}</span>
                      {row.errorMessage ? <span className="block text-danger">{row.errorMessage}</span> : null}
                    </Td>
                    <Td className="text-xs">{row.requestedBy?.name ?? "—"}</Td>
                    <Td className="text-xs">
                      {row.decidedBy?.name ?? "—"}
                      {row.decidedAt ? <span className="block text-muted">{when(row.decidedAt)}</span> : null}
                    </Td>
                    <Td>
                      <Badge tone={TONE[row.status] ?? "neutral"}>{row.status.charAt(0) + row.status.slice(1).toLowerCase()}</Badge>
                    </Td>
                  </tr>
                );
              })
            )}
          </tbody>
        </Table>
        <Pagination page={page} pageSize={PAGE_SIZE} total={history.total} basePath="/admin/ai/approvals" searchParams={{}} />
      </div>
    </div>
  );
}
