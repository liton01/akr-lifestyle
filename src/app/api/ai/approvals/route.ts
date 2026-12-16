import { listApprovals, toApprovalView } from "@/server/ai/approvals";
import { requireAiUser } from "@/server/ai/guard";
import { prisma } from "@/server/db";

/** GET /api/ai/approvals?status=PENDING|DONE&page=: AI action requests the user may see. */
export async function GET(request: Request) {
  const guard = await requireAiUser(request);
  if (!guard.ok) return guard.response;
  const params = new URL(request.url).searchParams;
  const status = params.get("status") === "DONE" ? "DONE" : params.get("status") === "PENDING" ? "PENDING" : undefined;
  const page = Math.min(Math.max(Number.parseInt(params.get("page") ?? "1", 10) || 1, 1), 500);
  const { rows, total } = await listApprovals(prisma, guard.user, { status, page, pageSize: 20 });
  return Response.json(
    {
      total,
      page,
      approvals: rows.map((row) => ({
        ...toApprovalView(row),
        requestedBy: row.requestedBy?.name ?? null,
        decidedBy: row.decidedBy?.name ?? null,
        decidedAt: row.decidedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        errorMessage: row.errorMessage,
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
