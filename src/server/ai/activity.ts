import "server-only";
import type { AiToolExecutionStatus, Prisma, PrismaClient } from "@prisma/client";
import { can } from "@/lib/permissions";
import type { CurrentUser } from "@/server/auth/session";
import { approvalVisibility } from "./approvals";
import { AI_TOOLS } from "./tools";

/** AI activity (tool executions) and usage figures for the AI dashboard. Managers see everyone's. */

export function activityVisibility(user: Pick<CurrentUser, "id" | "role">): Prisma.AiToolExecutionWhereInput {
  return can(user.role, "ai:manage") ? {} : { userId: user.id };
}

export const TOOL_LABEL: Record<string, string> = Object.fromEntries(AI_TOOLS.map((t) => [t.name, t.label]));

/** A short reference to what a tool call was about (order number, SKU, search, period). */
export function entityReference(input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  for (const key of ["orderNumber", "sku", "search", "query", "status", "period", "month"]) {
    if (typeof o[key] === "string" && o[key]) return `${key === "orderNumber" ? "Order" : key === "sku" ? "SKU" : key.charAt(0).toUpperCase() + key.slice(1)}: ${String(o[key]).slice(0, 60)}`;
  }
  if (typeof o.from === "string" && typeof o.to === "string") return `${o.from} to ${o.to}`;
  return null;
}

export async function listActivity(db: PrismaClient, user: CurrentUser, options: { status?: AiToolExecutionStatus; tool?: string; page: number; pageSize: number }) {
  const where: Prisma.AiToolExecutionWhereInput = {
    AND: [activityVisibility(user), options.status ? { status: options.status } : {}, options.tool ? { toolName: options.tool } : {}],
  };
  const [rows, total] = await Promise.all([
    db.aiToolExecution.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
      select: {
        id: true,
        toolName: true,
        status: true,
        input: true,
        errorMessage: true,
        durationMs: true,
        createdAt: true,
        conversationId: true,
        user: { select: { name: true, email: true } },
        approval: { select: { id: true, status: true } },
      },
    }),
    db.aiToolExecution.count({ where }),
  ]);
  return { rows, total };
}

export async function aiUsageSummary(db: PrismaClient, user: CurrentUser, since: Date) {
  const scope = activityVisibility(user);
  const conversationScope: Prisma.AiConversationWhereInput = can(user.role, "ai:manage") ? {} : { userId: user.id };
  const [conversations, toolCalls, failed, pendingApprovals, tokens] = await Promise.all([
    db.aiConversation.count({ where: conversationScope }),
    db.aiToolExecution.count({ where: { AND: [scope, { createdAt: { gte: since } }] } }),
    db.aiToolExecution.count({ where: { AND: [scope, { createdAt: { gte: since } }, { status: { in: ["FAILED", "DENIED"] } }] } }),
    db.aiActionApproval.count({ where: { AND: [approvalVisibility(user), { status: "PENDING", expiresAt: { gt: new Date() } }] } }),
    db.aiMessage.aggregate({ _sum: { inputTokens: true, outputTokens: true }, where: { createdAt: { gte: since }, conversation: conversationScope } }),
  ]);
  return {
    conversations,
    toolCalls,
    failed,
    pendingApprovals,
    inputTokens: tokens._sum.inputTokens ?? 0,
    outputTokens: tokens._sum.outputTokens ?? 0,
  };
}
