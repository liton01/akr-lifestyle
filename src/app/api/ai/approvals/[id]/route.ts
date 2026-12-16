import { z } from "zod";
import { cancelAction, decideAction, getApprovalForUser, toApprovalView } from "@/server/ai/approvals";
import { errorResponse, idSchema, jsonError, readJson, requireAiUser } from "@/server/ai/guard";
import { prisma } from "@/server/db";
import { LIMITS } from "@/server/rate-limit";

/**
 * GET  /api/ai/approvals/[id]: current state of one AI action request.
 * POST /api/ai/approvals/[id]: { decision: "approve" | "reject" | "cancel", note? }.
 * Approval re-checks permissions, verifies the entity hasn't changed, and executes at most once.
 */

async function idFrom(ctx: RouteContext<"/api/ai/approvals/[id]">) {
  const parsed = idSchema.safeParse((await ctx.params).id);
  return parsed.success ? parsed.data : null;
}

export async function GET(request: Request, ctx: RouteContext<"/api/ai/approvals/[id]">) {
  const guard = await requireAiUser(request);
  if (!guard.ok) return guard.response;
  const id = await idFrom(ctx);
  if (!id) return jsonError("This request was not found.", 404);
  try {
    const row = await getApprovalForUser(prisma, guard.user, id);
    return Response.json({ ...toApprovalView(row), errorMessage: row.errorMessage, result: row.result }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

const decisionSchema = z.object({ decision: z.enum(["approve", "reject", "cancel"]), note: z.string().trim().max(300).optional() });

export async function POST(request: Request, ctx: RouteContext<"/api/ai/approvals/[id]">) {
  const guard = await requireAiUser(request, { mutate: true, rateLimit: ["ai-decision", ...LIMITS.aiDecision] });
  if (!guard.ok) return guard.response;
  const id = await idFrom(ctx);
  if (!id) return jsonError("This request was not found.", 404);
  const body = await readJson(request, decisionSchema);
  if (!body.ok) return body.response;
  try {
    if (body.data.decision === "cancel") {
      await cancelAction(prisma, guard.user, id);
      return Response.json({ approvalId: id, status: "CANCELLED", message: "Request withdrawn. Nothing was changed." });
    }
    return Response.json(await decideAction(prisma, guard.user, id, body.data.decision, body.data.note ?? null));
  } catch (error) {
    return errorResponse(error);
  }
}
