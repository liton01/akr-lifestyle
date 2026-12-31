import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { after } from "next/server";
import { z } from "zod";
import { MAX_CHAT_MESSAGE, type ChatMessage, type ChatResponse } from "@/lib/live-chat";
import { errorResponse, jsonError, readJson } from "@/server/ai/guard";
import { streamAssistantReply } from "@/server/assistant/agent";
import { getCurrentUser } from "@/server/auth/session";
import { getChatOwner } from "@/server/chat-session";
import { prisma } from "@/server/db";
import { isAssistantConfigured } from "@/server/env";
import { notifyLiveChatWaiting } from "@/server/notifications";
import { LIMITS, hitRateLimit } from "@/server/rate-limit";
import { clientIp, isSameOrigin } from "@/server/request";
import {
  chatContactSchema,
  chatNamesSchema,
  chatState,
  clearChat,
  contactPrefill,
  customerMessages,
  findChat,
  markChatRead,
  messageTeam,
  openChat,
  setChatNames,
  startChat,
} from "@/server/services/live-chat";

/**
 * The store's chat box: ShopBuddy (the AI) and Live Chat with staff share one conversation. ShopBuddy
 * is for signed-in customers, because it looks up their orders. Live Chat is for everyone: visitors
 * give their name and phone number and are recognised by a cookie. Nobody can reach another chat.
 */

/** GET: the conversation, or with ?since=<ISO time> only staff replies after it (used while waiting for one). */
export async function GET(request: Request) {
  const owner = await getChatOwner();
  const since = new Date(new URL(request.url).searchParams.get("since") ?? "");
  const everything = Number.isNaN(since.getTime());
  const chat = await findChat(prisma, owner);
  const [messages, state, prefill] = await Promise.all([
    chat ? customerMessages(prisma, chat, everything ? {} : { since }) : [],
    chatState(prisma, owner, chat),
    everything ? contactPrefill(prisma, owner) : undefined,
  ]);
  return Response.json({ messages, state, prefill } satisfies ChatResponse, { headers: { "cache-control": "no-store" } });
}

const messageSchema = z.object({
  text: z.string().trim().min(1, "Type a message.").max(MAX_CHAT_MESSAGE, `Please keep messages under ${MAX_CHAT_MESSAGE} characters.`),
  to: z.enum(["assistant", "team"]),
});

/** POST: send one message to ShopBuddy or to the team. The reply is an AI SDK message stream. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Forbidden.", 403);
  const body = await readJson(request, messageSchema);
  if (!body.ok) return body.response;
  const { text, to } = body.data;

  try {
    const [owner, user] = await Promise.all([getChatOwner(), getCurrentUser()]);
    const chat = await openChat(prisma, owner);
    const limit = await hitRateLimit(prisma, `assistant:${user?.id ?? chat.id}`, ...LIMITS.assistant);
    if (!limit.allowed) return jsonError("You're sending messages very quickly. Please wait a few minutes and try again.", 429);
    // Visitors' messages always go to the team, and so do everyone's when there is no AI key.
    if (to === "assistant" && user && isAssistantConfigured()) return await streamAssistantReply({ user, chat, text });

    await messageTeam(prisma, chat.id, text);
    after(() => notifyLiveChatWaiting(prisma, chat.id));
    const state = await chatState(prisma, owner);
    return createUIMessageStreamResponse({
      stream: createUIMessageStream<ChatMessage>({ execute: ({ writer }) => writer.write({ type: "data-state", data: state, transient: true }) }),
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

const changeSchema = z.object({
  start: chatContactSchema.optional(),
  names: chatNamesSchema.optional(),
  read: z.literal(true).optional(),
  clear: z.literal(true).optional(),
});

/**
 * PATCH: start a Live Chat (name and phone), save the names used with ShopBuddy, mark staff replies as
 * read, or clear the conversation for a new chat. Returns the new state.
 */
export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Forbidden.", 403);
  const body = await readJson(request, changeSchema);
  if (!body.ok) return body.response;
  const { start, names, read, clear } = body.data;
  try {
    if (start) {
      const limit = await hitRateLimit(prisma, `live-chat-start:${await clientIp()}`, ...LIMITS.liveChatStart);
      if (!limit.allowed) return jsonError("Too many chats were started from your connection. Please try again later.", 429);
    }
    const owner = await getChatOwner({ create: Boolean(start) });
    if (start) await startChat(prisma, owner, start);
    if (names && owner.kind === "user") await setChatNames(prisma, owner.id, names);
    if (read) await markChatRead(prisma, owner);
    if (clear) await clearChat(prisma, owner);
    return Response.json({ state: await chatState(prisma, owner) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
