import "server-only";
import type { AiMessage, Prisma, PrismaClient } from "@prisma/client";
import type { UIMessage } from "ai";
import { NotFoundError } from "@/lib/errors";
import { writeAudit } from "@/server/audit";
import type { CurrentUser } from "@/server/auth/session";

/**
 * Conversations and messages. Every query is scoped by the owner's user id, so one staff member
 * can never read, rename or delete another's conversation (they get "not found", not "forbidden",
 * so the conversation's existence isn't revealed).
 */

export const NEW_CONVERSATION_TITLE = "New conversation";

export function titleFrom(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 60 ? `${clean.slice(0, 59).trimEnd()}…` : clean || NEW_CONVERSATION_TITLE;
}

export async function createConversation(db: PrismaClient, userId: string, title: string) {
  return db.aiConversation.create({ data: { userId, title: titleFrom(title) }, select: { id: true, title: true } });
}

export async function getOwnConversation(db: PrismaClient, userId: string, id: string) {
  const conversation = await db.aiConversation.findFirst({ where: { id, userId } });
  if (!conversation) throw new NotFoundError("Conversation not found.");
  return conversation;
}

export async function listConversations(db: PrismaClient, userId: string, options: { q?: string; page: number; pageSize: number }) {
  const where: Prisma.AiConversationWhereInput = { userId, ...(options.q ? { title: { contains: options.q, mode: "insensitive" } } : {}) };
  const [rows, total] = await Promise.all([
    db.aiConversation.findMany({
      where,
      orderBy: { lastMessageAt: "desc" },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
      select: { id: true, title: true, model: true, lastMessageAt: true, createdAt: true, _count: { select: { messages: true } } },
    }),
    db.aiConversation.count({ where }),
  ]);
  return { rows, total };
}

export async function renameConversation(db: PrismaClient, userId: string, id: string, title: string) {
  await getOwnConversation(db, userId, id);
  return db.aiConversation.update({ where: { id }, data: { title: titleFrom(title) }, select: { id: true, title: true } });
}

/** Deletes the conversation and its messages; tool logs and approvals are kept for the audit trail. */
export async function deleteConversation(db: PrismaClient, user: CurrentUser, id: string) {
  const conversation = await getOwnConversation(db, user.id, id);
  await db.aiConversation.delete({ where: { id: conversation.id } });
  await writeAudit(db, user, { action: "ai.conversation.delete", entityType: "AiConversation", entityId: conversation.id, metadata: { title: conversation.title } });
}

export function toUIMessage(row: Pick<AiMessage, "id" | "role" | "parts" | "createdAt">): UIMessage {
  return {
    id: row.id,
    role: row.role === "USER" ? "user" : "assistant",
    parts: (Array.isArray(row.parts) ? row.parts : []) as UIMessage["parts"],
    metadata: { createdAt: row.createdAt.toISOString() },
  };
}

export async function conversationMessages(db: PrismaClient, conversationId: string, take?: number) {
  const rows = await db.aiMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: take ? "desc" : "asc" },
    ...(take ? { take } : {}),
    select: { id: true, role: true, parts: true, createdAt: true },
  });
  return take ? rows.reverse() : rows;
}

/**
 * The context window sent to the model: the last `limit` messages, starting with a user message.
 * Tool results older than the last two exchanges are replaced by a short note to save tokens (the
 * assistant can call the tool again for fresh data).
 */
export function buildContext(messages: UIMessage[], keepFullResults = 4): UIMessage[] {
  let start = 0;
  while (start < messages.length && messages[start]!.role !== "user") start += 1;
  const window = messages.slice(start);
  const cutoff = window.length - keepFullResults;
  return window.map((message, index) => {
    if (index >= cutoff || message.role !== "assistant") return message;
    return {
      ...message,
      parts: message.parts.map((part) =>
        part.type.startsWith("tool-") && "state" in part && part.state === "output-available"
          ? ({ ...part, output: { ok: true, data: { note: "Earlier result omitted to save space. Call the tool again for current data." } } } as typeof part)
          : part,
      ),
    };
  });
}

export function plainText(parts: UIMessage["parts"]) {
  return parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("\n")
    .trim()
    .slice(0, 20_000);
}

export async function saveMessage(
  db: PrismaClient,
  data: { id?: string; conversationId: string; role: "USER" | "ASSISTANT"; parts: UIMessage["parts"]; model?: string | null; inputTokens?: number | null; outputTokens?: number | null; finishReason?: string | null; errorMessage?: string | null },
) {
  const message = await db.aiMessage.create({
    data: {
      ...(data.id ? { id: data.id } : {}),
      conversationId: data.conversationId,
      role: data.role,
      content: plainText(data.parts),
      parts: data.parts as unknown as Prisma.InputJsonValue,
      model: data.model ?? null,
      inputTokens: data.inputTokens ?? null,
      outputTokens: data.outputTokens ?? null,
      finishReason: data.finishReason ?? null,
      errorMessage: data.errorMessage ?? null,
    },
    select: { id: true },
  });
  await db.aiConversation.update({ where: { id: data.conversationId }, data: { lastMessageAt: new Date(), ...(data.model ? { model: data.model } : {}) } });
  return message;
}
