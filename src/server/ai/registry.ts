import "server-only";
import type { Prisma, PrismaClient } from "@prisma/client";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import type { ToolResult } from "@/lib/ai/types";
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { can, type Permission } from "@/lib/permissions";
import type { StoreSettings } from "@/lib/settings-schema";
import type { CurrentUser } from "@/server/auth/session";

/**
 * AKR AI tool registry. A tool is a small definition (name, permissions, zod input, run); the
 * registry handles everything else the same way for every tool:
 *   1. the model only ever sees tools the signed-in user's role allows,
 *   2. each call is logged (AiToolExecution: RUNNING → SUCCEEDED / FAILED / DENIED),
 *   3. permissions are re-checked and the input re-validated on the server,
 *   4. errors become short, user-safe messages; outputs are size-capped before storage.
 * Tools never take a user id from the model: identity always comes from the verified session.
 */

export type ToolGroup = "orders" | "inventory" | "sales" | "reports" | "actions";

export type ToolContext = {
  db: PrismaClient;
  user: CurrentUser;
  settings: StoreSettings;
  timeZone: string;
  now: Date;
  conversationId: string | null;
  /** AiToolExecution id of the current call (set by the registry). */
  executionId: string | null;
};

export type AiTool<S extends z.ZodType = z.ZodType> = {
  name: string;
  group: ToolGroup;
  /** Short English label for activity screens. */
  label: string;
  description: string;
  /** All of these are required (in addition to ai:use). */
  permissions: Permission[];
  input: S;
  run: (input: z.infer<S>, ctx: ToolContext) => Promise<unknown>;
};

export function defineTool<S extends z.ZodType>(definition: AiTool<S>): AiTool<S> {
  return definition;
}

export function canUseTool(user: Pick<CurrentUser, "role">, def: Pick<AiTool, "permissions">): boolean {
  return can(user.role, "ai:use") && def.permissions.every((permission) => can(user.role, permission));
}

export function toolsForUser<T extends Pick<AiTool, "permissions">>(tools: readonly T[], user: Pick<CurrentUser, "role">): T[] {
  return tools.filter((def) => canUseTool(user, def));
}

const MAX_STORED_OUTPUT = 24_000;

function storable(value: unknown): Prisma.InputJsonValue {
  const json = JSON.stringify(value ?? null);
  if (json.length <= MAX_STORED_OUTPUT) return JSON.parse(json) as Prisma.InputJsonValue;
  return { truncated: true, preview: json.slice(0, MAX_STORED_OUTPUT) };
}

function errorResult(error: unknown): { result: ToolResult; code: string; logMessage: string } {
  if (error instanceof ForbiddenError) return { result: { ok: false, error: error.message, code: "FORBIDDEN" }, code: "FORBIDDEN", logMessage: error.message };
  if (error instanceof NotFoundError) return { result: { ok: false, error: error.message, code: "NOT_FOUND" }, code: "NOT_FOUND", logMessage: error.message };
  if (error instanceof ConflictError) return { result: { ok: false, error: error.message, code: "CONFLICT" }, code: "CONFLICT", logMessage: error.message };
  if (error instanceof ValidationError || error instanceof z.ZodError) {
    const message = error instanceof ValidationError ? error.message : "Some of the details given are not valid.";
    return { result: { ok: false, error: message, code: "INVALID" }, code: "INVALID", logMessage: message };
  }
  if (error instanceof AppError) return { result: { ok: false, error: error.message, code: "ERROR" }, code: "ERROR", logMessage: error.message };
  console.error("[AKR AI] tool failed:", error);
  return { result: { ok: false, error: "This information could not be loaded right now. Please try again.", code: "ERROR" }, code: "ERROR", logMessage: error instanceof Error ? error.message.slice(0, 500) : "Unknown error" };
}

/** Run one tool call through the full pipeline. Also used directly by tests. */
export async function executeTool(def: AiTool, rawInput: unknown, ctx: ToolContext, toolCallId: string): Promise<ToolResult> {
  const started = Date.now();
  const execution = await ctx.db.aiToolExecution.create({
    data: {
      conversationId: ctx.conversationId,
      userId: ctx.user.id,
      toolCallId: toolCallId.slice(0, 200),
      toolName: def.name,
      permission: def.permissions.join(",") || null,
      input: storable(rawInput),
      status: "RUNNING",
    },
    select: { id: true },
  });
  const finish = (data: Prisma.AiToolExecutionUpdateInput) =>
    ctx.db.aiToolExecution.update({ where: { id: execution.id }, data: { ...data, durationMs: Date.now() - started, completedAt: new Date() } });

  if (!canUseTool(ctx.user, def)) {
    await finish({ status: "DENIED", errorCode: "FORBIDDEN", errorMessage: "Missing permission" });
    return { ok: false, error: "You don't have permission to use this.", code: "FORBIDDEN" };
  }
  const parsed = def.input.safeParse(rawInput);
  if (!parsed.success) {
    await finish({ status: "DENIED", errorCode: "INVALID", errorMessage: parsed.error.issues.map((i) => i.message).join("; ").slice(0, 500) });
    return { ok: false, error: "Some of the details given are not valid.", code: "INVALID" };
  }
  try {
    const data = await def.run(parsed.data, { ...ctx, executionId: execution.id });
    await finish({ status: "SUCCEEDED", output: storable(data) });
    return { ok: true, data };
  } catch (error) {
    const { result, code, logMessage } = errorResult(error);
    await finish({ status: "FAILED", errorCode: code, errorMessage: logMessage });
    return result;
  }
}

/** AI SDK tool set for the user's permitted tools, each wired through executeTool. */
export function buildToolSet(tools: readonly AiTool[], ctx: ToolContext): ToolSet {
  const set: ToolSet = {};
  for (const def of toolsForUser(tools, ctx.user)) {
    set[def.name] = tool({
      description: def.description,
      inputSchema: def.input,
      execute: (input: unknown, options: { toolCallId: string }) => executeTool(def, input, ctx, options.toolCallId),
    });
  }
  return set;
}
