import "server-only";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { can, isStaffRole, type Permission } from "@/lib/permissions";
import { getCurrentUser, type CurrentUser } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { hitRateLimit } from "@/server/rate-limit";
import { isSameOrigin } from "@/server/request";

/**
 * Shared checks for every /api/ai route. The user always comes from the verified session cookie;
 * nothing the client or the model sends can change who is acting.
 */

export function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "cache-control": "no-store" } });
}

type GuardResult = { ok: true; user: CurrentUser } | { ok: false; response: Response };

export async function requireAiUser(request: Request, options: { mutate?: boolean; permission?: Permission; rateLimit?: readonly [string, number, number] } = {}): Promise<GuardResult> {
  // Same-origin check for anything that changes state (cookies alone are not proof of intent).
  if (options.mutate && !isSameOrigin(request)) return { ok: false, response: jsonError("Forbidden.", 403) };
  const user = await getCurrentUser();
  if (!user) return { ok: false, response: jsonError("Please sign in.", 401) };
  if (!isStaffRole(user.role) || !can(user.role, "ai:use")) return { ok: false, response: jsonError("You don't have access to AKR AI.", 403) };
  if (options.permission && !can(user.role, options.permission)) return { ok: false, response: jsonError("You don't have permission for this.", 403) };
  if (options.rateLimit) {
    const [key, limit, windowSeconds] = options.rateLimit;
    const result = await hitRateLimit(prisma, `${key}:${user.id}`, limit, windowSeconds);
    if (!result.allowed) return { ok: false, response: jsonError("Too many requests. Please wait a few minutes and try again.", 429) };
  }
  return { ok: true, user };
}

/** Parse a small JSON body with a zod schema. */
export async function readJson<S extends z.ZodType>(request: Request, schema: S, maxBytes = 20_000): Promise<{ ok: true; data: z.infer<S> } | { ok: false; response: Response }> {
  const raw = await request.text();
  if (raw.length > maxBytes) return { ok: false, response: jsonError("Request is too large.", 413) };
  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return { ok: false, response: jsonError("Invalid request.", 400) };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { ok: false, response: jsonError(parsed.error.issues[0]?.message ?? "Invalid request.", 400) };
  return { ok: true, data: parsed.data };
}

/** Map thrown errors to safe JSON responses. */
export function errorResponse(error: unknown) {
  if (error instanceof AppError) return jsonError(error.message, error.status);
  console.error("[AKR AI] request failed:", error);
  return jsonError("Something went wrong. Please try again.", 500);
}

/** Ids are cuids or AI SDK ids: short, URL-safe strings. */
export const idSchema = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "Invalid id.");
