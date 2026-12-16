import "server-only";
import type { AiActionApproval, Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { ApprovalDecisionResult, ApprovalView } from "@/lib/ai/types";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { can, PERMISSIONS, type Actor, type Permission } from "@/lib/permissions";
import { writeAudit } from "@/server/audit";
import type { CurrentUser } from "@/server/auth/session";
import { adjustStock } from "@/server/services/inventory";
import { cancelOrder, updateOrderStatus } from "@/server/services/orders";
import type { ToolContext } from "./registry";

/**
 * Approval workflow for every change AKR AI proposes. The assistant can only create a PENDING
 * request; nothing changes until a person approves it. Approval:
 *   1. atomically claims the request (PENDING → APPROVED, only if not expired), so a double click,
 *      a replayed request or two staff approving at once can never execute it twice;
 *   2. re-checks that the approver (from the verified session) holds the action's permission;
 *   3. re-reads the entity and refuses if it changed since the request was made;
 *   4. runs the existing business service (which locks rows, validates, uses a transaction and
 *      writes its own audit entry);
 *   5. stores the result and writes an "ai.action.*" audit entry with before/after state.
 */

type Detail = { label: string; value: string };
type Display = { title: string; details: Detail[]; warnings: string[]; entityLabel: string; adminUrl: string };
type StoredPayload = { input: Record<string, unknown>; snapshot: Record<string, unknown>; display: Display; dedupeKey: string };

type Handler<I> = {
  permission: Permission;
  entityType: string;
  schema: z.ZodType<I>;
  dedupeKey: (input: I) => string;
  /** Re-read the entity; throw ConflictError if it no longer matches the snapshot. Returns the current state. */
  verify: (db: PrismaClient, input: I, snapshot: Record<string, unknown>) => Promise<Record<string, unknown>>;
  execute: (db: PrismaClient, actor: Actor, input: I) => Promise<{ newState: Record<string, unknown>; details: Detail[] }>;
};

const orderTransitionSchema = z.object({
  orderId: z.string().min(1).max(64),
  orderNumber: z.string().min(1).max(40),
  toStatus: z.enum(["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED", "RETURNED", "CANCELLED"]),
  note: z.string().max(500).nullable().optional(),
  reason: z.string().min(3).max(500).nullable().optional(),
  courierName: z.string().max(100).nullable().optional(),
  trackingNumber: z.string().max(100).nullable().optional(),
});
type OrderTransitionInput = z.infer<typeof orderTransitionSchema>;

const orderHandler: Handler<OrderTransitionInput> = {
  permission: "order:update",
  entityType: "Order",
  schema: orderTransitionSchema,
  dedupeKey: (input) => `${input.orderId}:${input.toStatus}`,
  verify: async (db, input, snapshot) => {
    const order = await db.order.findUnique({ where: { id: input.orderId }, select: { status: true, paymentStatus: true } });
    if (!order) throw new NotFoundError("The order no longer exists.");
    if (order.status !== snapshot.status) {
      throw new ConflictError(`Order ${input.orderNumber} is now ${order.status} (it was ${String(snapshot.status)} when this was requested). Nothing was changed; ask again if needed.`);
    }
    return { status: order.status, paymentStatus: order.paymentStatus };
  },
  execute: async (db, actor, input) => {
    const outcome =
      input.toStatus === "CANCELLED"
        ? await cancelOrder(db, input.orderId, { type: "STAFF", actor }, input.reason || input.note || "Cancelled by staff (AKR AI)")
        : await updateOrderStatus(db, actor, input.orderId, {
            status: input.toStatus,
            note: input.note ?? null,
            ...(input.toStatus === "SHIPPED" ? { courierName: input.courierName ?? undefined, trackingNumber: input.trackingNumber ?? undefined } : {}),
          });
    if (!outcome.changed) throw new ConflictError(`Order ${input.orderNumber} is already ${outcome.order.status}. Nothing was changed.`);
    return {
      newState: { status: outcome.order.status, paymentStatus: outcome.order.paymentStatus },
      details: [
        { label: "Order", value: input.orderNumber },
        { label: "New status", value: outcome.order.status },
      ],
    };
  },
};

const stockSchema = z.object({
  variantId: z.string().min(1).max(64),
  sku: z.string().min(1).max(100),
  productName: z.string().max(300),
  mode: z.enum(["DELTA", "SET"]),
  quantity: z.number().int().min(-1_000_000).max(1_000_000),
  reason: z.string().trim().min(3).max(280),
});
type StockInput = z.infer<typeof stockSchema>;

const stockHandler: Handler<StockInput> = {
  permission: "inventory:adjust",
  entityType: "ProductVariant",
  schema: stockSchema,
  dedupeKey: (input) => `${input.variantId}:${input.mode}:${input.quantity}`,
  verify: async (db, input, snapshot) => {
    const inv = await db.inventory.findUnique({ where: { variantId: input.variantId }, select: { quantity: true } });
    const quantity = inv?.quantity ?? 0;
    if (quantity !== snapshot.quantity) {
      throw new ConflictError(`Stock for ${input.sku} changed from ${String(snapshot.quantity)} to ${quantity} since this was requested. Nothing was changed; ask again if needed.`);
    }
    return { quantity };
  },
  execute: async (db, actor, input) => {
    const result = await adjustStock(db, actor, { variantId: input.variantId, mode: input.mode, quantity: input.quantity, reason: `${input.reason} (via AKR AI)`.slice(0, 300) });
    return {
      newState: { quantity: result.after },
      details: [
        { label: "SKU", value: input.sku },
        { label: "Stock", value: `${result.before} → ${result.after}` },
      ],
    };
  },
};

export const ACTION_HANDLERS = {
  "order.confirm": orderHandler,
  "order.process": orderHandler,
  "order.cancel": orderHandler,
  "order.updateStatus": orderHandler,
  "inventory.adjust": stockHandler,
} as const;

export type ActionType = keyof typeof ACTION_HANDLERS;

export const ACTION_LABELS: Record<ActionType, string> = {
  "order.confirm": "Confirm order",
  "order.process": "Process order",
  "order.cancel": "Cancel order",
  "order.updateStatus": "Update order status",
  "inventory.adjust": "Adjust stock",
};

function payloadOf(row: Pick<AiActionApproval, "payload">): StoredPayload {
  return row.payload as unknown as StoredPayload;
}

export function toApprovalView(row: AiActionApproval, reused = false): ApprovalView {
  const payload = payloadOf(row);
  return {
    view: "approval",
    approvalId: row.id,
    status: row.status,
    actionType: row.actionType,
    title: payload.display.title,
    summary: row.summary,
    entity: { type: row.entityType ?? "", id: row.entityId ?? "", label: payload.display.entityLabel, adminUrl: payload.display.adminUrl },
    details: payload.display.details,
    warnings: payload.display.warnings,
    expiresAt: row.expiresAt.toISOString(),
    reused,
  };
}

/** Mark unanswered requests past their expiry time as EXPIRED. */
export async function expireApprovals(db: PrismaClient, now = new Date()) {
  const result = await db.aiActionApproval.updateMany({ where: { status: "PENDING", expiresAt: { lte: now } }, data: { status: "EXPIRED" } });
  return result.count;
}

/**
 * Create (or reuse) a pending action request. Called by the request… tools after they have
 * checked the business rules and taken a snapshot of the entity's current state.
 */
export async function requestAction(
  ctx: ToolContext,
  request: {
    actionType: ActionType;
    input: unknown;
    snapshot: Record<string, unknown>;
    entityId: string;
    summary: string;
    display: Display;
  },
): Promise<ApprovalView> {
  const handler = ACTION_HANDLERS[request.actionType] as Handler<unknown>;
  if (!can(ctx.user.role, handler.permission)) throw new ForbiddenError("You don't have permission to request this change.");
  const input = handler.schema.parse(request.input) as Record<string, unknown>;
  const dedupeKey = handler.dedupeKey(input);
  await expireApprovals(ctx.db, ctx.now);

  const existing = await ctx.db.aiActionApproval.findFirst({
    where: { actionType: request.actionType, entityId: request.entityId, status: "PENDING", payload: { path: ["dedupeKey"], equals: dedupeKey } },
    orderBy: { createdAt: "desc" },
  });
  if (existing) return toApprovalView(existing, true);

  const payload: StoredPayload = { input, snapshot: request.snapshot, display: request.display, dedupeKey };
  const row = await ctx.db.aiActionApproval.create({
    data: {
      conversationId: ctx.conversationId,
      toolExecutionId: ctx.executionId,
      requestedById: ctx.user.id,
      actionType: request.actionType,
      summary: request.summary.slice(0, 500),
      payload: payload as unknown as Prisma.InputJsonValue,
      requiredPermission: handler.permission,
      entityType: handler.entityType,
      entityId: request.entityId,
      expiresAt: new Date(ctx.now.getTime() + ctx.settings.ai.approvalExpiryMinutes * 60_000),
    },
  });
  return toApprovalView(row);
}

function permissionsOf(user: Pick<CurrentUser, "role">): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(user.role, p));
}

/** Requests the user may see: their own, ones they are allowed to decide, or all for AI managers. */
export function approvalVisibility(user: Pick<CurrentUser, "id" | "role">): Prisma.AiActionApprovalWhereInput {
  if (can(user.role, "ai:manage")) return {};
  return { OR: [{ requestedById: user.id }, { requiredPermission: { in: permissionsOf(user) } }] };
}

export async function getApprovalForUser(db: PrismaClient, user: CurrentUser, id: string) {
  const row = await db.aiActionApproval.findFirst({ where: { AND: [{ id }, approvalVisibility(user)] } });
  if (!row) throw new NotFoundError("This request was not found.");
  return row;
}

/** Approve or reject a pending request. Identity and permissions come from the verified session. */
export async function decideAction(
  db: PrismaClient,
  user: CurrentUser,
  approvalId: string,
  decision: "approve" | "reject",
  note: string | null,
  now = new Date(),
): Promise<ApprovalDecisionResult> {
  if (!can(user.role, "ai:use")) throw new ForbiddenError();
  await expireApprovals(db, now);
  const approval = await getApprovalForUser(db, user, approvalId);
  const handler = ACTION_HANDLERS[approval.actionType as ActionType] as Handler<unknown> | undefined;
  if (!handler) throw new ConflictError("This request type is no longer supported.");
  if (!can(user.role, approval.requiredPermission as Permission)) throw new ForbiddenError("You don't have permission to decide this request.");
  const payload = payloadOf(approval);
  const auditBase = {
    entityType: approval.entityType ?? handler.entityType,
    entityId: approval.entityId,
  };
  const approvalInfo = { approvalId: approval.id, actionType: approval.actionType, conversationId: approval.conversationId, requestedById: approval.requestedById };

  if (approval.status !== "PENDING") {
    throw new ConflictError(approval.status === "EXPIRED" ? "This request has expired. Ask AKR AI again to create a new one." : `This request was already ${approval.status.toLowerCase()}.`);
  }

  if (decision === "reject") {
    const claimed = await db.aiActionApproval.updateMany({
      where: { id: approval.id, status: "PENDING" },
      data: { status: "REJECTED", decidedById: user.id, decidedAt: now, decisionNote: note?.slice(0, 500) ?? null },
    });
    if (claimed.count === 0) throw new ConflictError("This request was already handled.");
    await writeAudit(db, user, { action: "ai.action.reject", ...auditBase, metadata: { ...approvalInfo, note } });
    return { approvalId: approval.id, status: "REJECTED", message: "Request rejected. Nothing was changed." };
  }

  // Claim first: only one approval can move PENDING → APPROVED, and never after expiry.
  const claimed = await db.aiActionApproval.updateMany({
    where: { id: approval.id, status: "PENDING", expiresAt: { gt: now } },
    data: { status: "APPROVED", decidedById: user.id, decidedAt: now, decisionNote: note?.slice(0, 500) ?? null },
  });
  if (claimed.count === 0) throw new ConflictError("This request was already handled or has expired.");

  const toolName = approval.toolExecutionId
    ? ((await db.aiToolExecution.findUnique({ where: { id: approval.toolExecutionId }, select: { toolName: true } }))?.toolName ?? null)
    : null;
  try {
    const input = handler.schema.parse(payload.input);
    const previousState = await handler.verify(db, input, payload.snapshot);
    const { newState, details } = await handler.execute(db, user, input);
    await db.aiActionApproval.update({
      where: { id: approval.id },
      data: { status: "EXECUTED", executedAt: new Date(), result: { previousState, newState, details } as Prisma.InputJsonValue },
    });
    await writeAudit(db, user, {
      action: "ai.action.execute",
      ...auditBase,
      metadata: { ...approvalInfo, toolName, decidedById: user.id, previousState, newState, result: "EXECUTED" } as Prisma.InputJsonValue,
    });
    return { approvalId: approval.id, status: "EXECUTED", message: `${ACTION_LABELS[approval.actionType as ActionType] ?? "Action"} done.`, result: details };
  } catch (error) {
    // Domain errors (AppError) carry user-safe messages; anything else is logged and replaced.
    const message =
      error instanceof AppError ? error.message : error instanceof z.ZodError ? "The request details are no longer valid." : "The action could not be completed. Nothing was changed.";
    if (!(error instanceof AppError || error instanceof z.ZodError)) console.error("[AKR AI] approved action failed:", error);
    await db.aiActionApproval.update({ where: { id: approval.id }, data: { status: "FAILED", errorMessage: message.slice(0, 500) } });
    await writeAudit(db, user, { action: "ai.action.fail", ...auditBase, metadata: { ...approvalInfo, toolName, decidedById: user.id, error: message, result: "FAILED" } });
    return { approvalId: approval.id, status: "FAILED", message };
  }
}

/** Requester (or an AI manager) withdraws a pending request. */
export async function cancelAction(db: PrismaClient, user: CurrentUser, approvalId: string) {
  const approval = await getApprovalForUser(db, user, approvalId);
  if (approval.requestedById !== user.id && !can(user.role, "ai:manage")) throw new ForbiddenError();
  const claimed = await db.aiActionApproval.updateMany({ where: { id: approval.id, status: "PENDING" }, data: { status: "CANCELLED", decidedById: user.id, decidedAt: new Date() } });
  if (claimed.count === 0) throw new ConflictError("This request was already handled.");
  await writeAudit(db, user, { action: "ai.action.cancel", entityType: approval.entityType ?? "", entityId: approval.entityId, metadata: { approvalId: approval.id, actionType: approval.actionType } });
}

export async function listApprovals(db: PrismaClient, user: CurrentUser, options: { status?: "PENDING" | "DONE"; page: number; pageSize: number }) {
  await expireApprovals(db);
  const where: Prisma.AiActionApprovalWhereInput = {
    AND: [approvalVisibility(user), options.status === "PENDING" ? { status: "PENDING" } : options.status === "DONE" ? { status: { not: "PENDING" } } : {}],
  };
  const [rows, total] = await Promise.all([
    db.aiActionApproval.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
      include: { requestedBy: { select: { name: true, email: true } }, decidedBy: { select: { name: true, email: true } } },
    }),
    db.aiActionApproval.count({ where }),
  ]);
  return { rows, total };
}
