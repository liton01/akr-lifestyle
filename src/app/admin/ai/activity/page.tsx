import type { AiToolExecutionStatus } from "@prisma/client";
import Link from "next/link";
import { EmptyRow, FilterBar, FilterField, filterInput, Table, Td, Th } from "@/components/admin/ui";
import { Badge } from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";
import { can } from "@/lib/permissions";
import { firstParam, parsePositiveInt } from "@/lib/utils";
import { entityReference, listActivity, TOOL_LABEL } from "@/server/ai/activity";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";

export const metadata = { title: "AI activity" };
const PAGE_SIZE = 30;
const STATUSES = ["RUNNING", "SUCCEEDED", "FAILED", "DENIED"] as const;
const TONE = { RUNNING: "info", SUCCEEDED: "success", FAILED: "danger", DENIED: "warning" } as const;

export default async function AiActivityPage({ searchParams }: PageProps<"/admin/ai/activity">) {
  const user = await requireStaffPage("ai:use", "/admin/ai/activity");
  const params = await searchParams;
  const statusParam = firstParam(params.status);
  const status = STATUSES.includes(statusParam as AiToolExecutionStatus) ? (statusParam as AiToolExecutionStatus) : undefined;
  const toolParam = firstParam(params.tool);
  const tool = toolParam && TOOL_LABEL[toolParam] ? toolParam : undefined;
  const page = parsePositiveInt(params.page, 1, 1000);
  const [{ rows, total }, settings] = await Promise.all([listActivity(prisma, user, { status, tool, page, pageSize: PAGE_SIZE }), getSettings()]);
  const tz = settings.general.timeZone || "Asia/Dhaka";
  const everyone = can(user.role, "ai:manage");

  return (
    <div>
      <p className="mb-3 text-sm text-muted">{everyone ? "Every tool AKR AI ran for any staff member." : "Every tool AKR AI ran for you."} Write actions also appear in the Audit log.</p>
      <FilterBar action="/admin/ai/activity" resetHref="/admin/ai/activity">
        <FilterField label="Status" htmlFor="status">
          <select id="status" name="status" defaultValue={status ?? ""} className={filterInput}>
            <option value="">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.charAt(0) + s.slice(1).toLowerCase()}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Tool" htmlFor="tool">
          <select id="tool" name="tool" defaultValue={tool ?? ""} className={filterInput}>
            <option value="">All tools</option>
            {Object.entries(TOOL_LABEL).map(([name, label]) => (
              <option key={name} value={name}>
                {label}
              </option>
            ))}
          </select>
        </FilterField>
      </FilterBar>
      <Table>
        <thead>
          <tr>
            <Th>Time</Th>
            <Th>User</Th>
            <Th>Action</Th>
            <Th>Tool</Th>
            <Th>Entity reference</Th>
            <Th>Status</Th>
            <Th align="right">Duration</Th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <EmptyRow colSpan={7}>No AI activity matches.</EmptyRow>
          ) : (
            rows.map((row) => (
              <tr key={row.id}>
                <Td className="whitespace-nowrap text-xs">{row.createdAt.toLocaleString("en-GB", { timeZone: tz, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", second: "2-digit" })}</Td>
                <Td className="text-xs">
                  {row.user?.name ?? "—"}
                  {everyone && row.user?.email ? <span className="block text-muted">{row.user.email}</span> : null}
                </Td>
                <Td>
                  {TOOL_LABEL[row.toolName] ?? row.toolName}
                  {row.approval ? (
                    <Link href="/admin/ai/approvals" className="ml-1 text-xs text-gold-deep hover:underline">
                      ({row.approval.status.toLowerCase()})
                    </Link>
                  ) : null}
                  {row.errorMessage ? <span className="block text-xs text-danger">{row.errorMessage}</span> : null}
                </Td>
                <Td className="font-mono text-xs text-muted">{row.toolName}</Td>
                <Td className="text-xs text-charcoal">{entityReference(row.input) ?? "—"}</Td>
                <Td>
                  <Badge tone={TONE[row.status]}>{row.status.charAt(0) + row.status.slice(1).toLowerCase()}</Badge>
                </Td>
                <Td align="right" className="text-xs text-muted">
                  {row.durationMs === null ? "—" : `${row.durationMs} ms`}
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </Table>
      <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/admin/ai/activity" searchParams={{ status, tool }} />
    </div>
  );
}
