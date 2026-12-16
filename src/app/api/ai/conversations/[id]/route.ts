import { z } from "zod";
import { conversationMessages, deleteConversation, getOwnConversation, renameConversation, toUIMessage } from "@/server/ai/conversations";
import { errorResponse, idSchema, jsonError, readJson, requireAiUser } from "@/server/ai/guard";
import { prisma } from "@/server/db";

/**
 * GET    /api/ai/conversations/[id]: the conversation and its messages (owner only).
 * PATCH  /api/ai/conversations/[id]: rename { title }.
 * DELETE /api/ai/conversations/[id]: delete it and its messages (tool logs and approvals are kept).
 * Another user's conversation always answers 404.
 */

async function idFrom(ctx: RouteContext<"/api/ai/conversations/[id]">) {
  const parsed = idSchema.safeParse((await ctx.params).id);
  return parsed.success ? parsed.data : null;
}

export async function GET(request: Request, ctx: RouteContext<"/api/ai/conversations/[id]">) {
  const guard = await requireAiUser(request);
  if (!guard.ok) return guard.response;
  const id = await idFrom(ctx);
  if (!id) return jsonError("Conversation not found.", 404);
  try {
    const conversation = await getOwnConversation(prisma, guard.user.id, id);
    const messages = await conversationMessages(prisma, conversation.id);
    return Response.json(
      { id: conversation.id, title: conversation.title, model: conversation.model, messages: messages.map(toUIMessage) },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/ai/conversations/[id]">) {
  const guard = await requireAiUser(request, { mutate: true });
  if (!guard.ok) return guard.response;
  const id = await idFrom(ctx);
  if (!id) return jsonError("Conversation not found.", 404);
  const body = await readJson(request, z.object({ title: z.string().trim().min(1).max(120) }));
  if (!body.ok) return body.response;
  try {
    return Response.json(await renameConversation(prisma, guard.user.id, id, body.data.title));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/ai/conversations/[id]">) {
  const guard = await requireAiUser(request, { mutate: true });
  if (!guard.ok) return guard.response;
  const id = await idFrom(ctx);
  if (!id) return jsonError("Conversation not found.", 404);
  try {
    await deleteConversation(prisma, guard.user, id);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
