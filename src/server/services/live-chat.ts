import type { Prisma, PrismaClient, SupportChat, SupportChatStatus } from "@prisma/client";
import { z } from "zod";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { DEFAULT_ASSISTANT_NAME, MAX_CHAT_NAME, type ChatContact, type ChatMessage, type ChatState } from "@/lib/live-chat";
import type { Actor } from "@/lib/permissions";
import { bdPhoneSchema, idSchema } from "@/lib/validation/common";
import { writeAudit } from "@/server/audit";
import type { Db } from "@/server/db";
import { assertPermission } from "@/server/services/authz";

/**
 * Live chat: one thread per customer, shared by the customer, ShopBuddy (the AI) and staff.
 * Customer functions take the owner of the request (the signed-in user, or the visitor's cookie), so
 * nobody can reach another person's chat.
 * Staff functions check `messages:read`, like the Contact page messages.
 */

/** Messages shown to the customer when the chat opens. */
const CUSTOMER_MESSAGES = 60;
const STAFF_MESSAGES = 200;
const RECENT_MS = 60 * 60_000;

const STATUS: Record<SupportChatStatus, ChatState["status"]> = { ASSISTANT_ONLY: "none", WAITING: "waiting", ANSWERED: "answered", RESOLVED: "resolved" };

const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;
/** Names end up in ShopBuddy's instructions, so anything a name doesn't need is dropped. */
const safeName = (name: string | null | undefined) => firstName(name)?.replace(/[^\p{L}\p{M}\p{N}.'’-]/gu, "").slice(0, MAX_CHAT_NAME) || null;

// ─── Customer ────────────────────────────────────────────────────────────────

/** Whose chat it is: an account, or a visitor's cookie (null until they start a chat). */
export type ChatOwner = { kind: "user"; id: string; name: string } | { kind: "guest"; tokenHash: string | null };

const ownerKey = (owner: ChatOwner) => (owner.kind === "user" ? { userId: owner.id } : owner.tokenHash ? { guestTokenHash: owner.tokenHash } : null);

export async function findChat(db: Db, owner: ChatOwner) {
  const key = ownerKey(owner);
  return key ? db.supportChat.findUnique({ where: key as Prisma.SupportChatWhereUniqueInput }) : null;
}

/** The chat to write in. An account's is created on first use; a visitor starts theirs with the form. */
export async function openChat(db: Db, owner: ChatOwner) {
  if (owner.kind === "user") return db.supportChat.upsert({ where: { userId: owner.id }, create: { userId: owner.id }, update: {} });
  const chat = await findChat(db, owner);
  if (!chat) throw new ConflictError("Please enter your name and phone number to start the chat.");
  return chat;
}

export const chatContactSchema = z.object({
  name: z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(2, "Enter your name.").max(100, "Keep your name under 100 characters.")),
  phone: bdPhoneSchema,
});

/** The Live Chat form: remember who is asking and connect them to the team. */
export async function startChat(db: Db, owner: ChatOwner, contact: ChatContact) {
  const key = ownerKey(owner);
  if (!key) throw new Error("A visitor needs a chat token before a chat can start.");
  const data = { contactName: contact.name, contactPhone: contact.phone, mode: "TEAM" as const };
  return db.supportChat.upsert({ where: key as Prisma.SupportChatWhereUniqueInput, create: { ...key, ...data }, update: data });
}

/** What the account already knows, to save signed-in customers some typing. */
export async function contactPrefill(db: Db, owner: ChatOwner): Promise<ChatContact> {
  if (owner.kind === "guest") return { name: "", phone: "" };
  const profile = await db.customerProfile.findUnique({ where: { userId: owner.id }, select: { phone: true } });
  return { name: owner.name, phone: profile?.phone ?? "" };
}

/** Moves a chat started as a visitor into the account the visitor has just signed in to. */
export async function claimGuestChat(db: PrismaClient, guestTokenHash: string, userId: string) {
  await db.$transaction(async (tx) => {
    const guest = await tx.supportChat.findUnique({ where: { guestTokenHash } });
    if (!guest) return;
    const own = await tx.supportChat.findUnique({ where: { userId } });
    if (!own) {
      await tx.supportChat.update({ where: { id: guest.id }, data: { userId, guestTokenHash: null } });
      return;
    }
    await tx.supportMessage.updateMany({ where: { chatId: guest.id }, data: { chatId: own.id } });
    await tx.supportChat.delete({ where: { id: guest.id } });
    // The visitor's chat is what the customer was just doing, unless only the account's has a question waiting.
    const current = guest.status === "ASSISTANT_ONLY" || (own.status === "WAITING" && guest.status !== "WAITING") ? own : guest;
    await tx.supportChat.update({
      where: { id: own.id },
      data: {
        status: current.status,
        mode: current.mode,
        question: current.question,
        waitingSince: current.waitingSince,
        contactName: guest.contactName ?? own.contactName,
        contactPhone: guest.contactPhone ?? own.contactPhone,
        customerReadAt: new Date(Math.min(own.customerReadAt.getTime(), guest.customerReadAt.getTime())),
        lastMessageAt: new Date(Math.max(own.lastMessageAt.getTime(), guest.lastMessageAt.getTime())),
      },
    });
  });
}

export async function chatState(db: Db, owner: ChatOwner, chat?: SupportChat | null): Promise<ChatState> {
  const row = chat === undefined ? await findChat(db, owner) : chat;
  const involved = row !== null && row.status !== "ASSISTANT_ONLY";
  return {
    guest: owner.kind === "guest",
    contact: row?.contactName && row.contactPhone ? { name: row.contactName, phone: row.contactPhone } : null,
    target: owner.kind === "guest" || row?.mode === "TEAM" ? "team" : "assistant",
    status: row ? STATUS[row.status] : "none",
    unread: involved ? await db.supportMessage.count({ where: { chatId: row.id, sender: "STAFF", createdAt: { gt: row.customerReadAt } } }) : 0,
    recent: involved && row.status !== "RESOLVED" && Date.now() - row.lastMessageAt.getTime() < RECENT_MS,
    customerName: row?.customerName ?? safeName(owner.kind === "user" ? owner.name : row?.contactName) ?? "there",
    assistantName: row?.assistantName ?? DEFAULT_ASSISTANT_NAME,
  };
}

/**
 * The messages the customer sees, oldest first. With `since`, only staff replies after that time:
 * everything else in the thread came from the customer's own screen.
 */
export async function customerMessages(db: Db, chat: SupportChat, options: { since?: Date; take?: number } = {}): Promise<ChatMessage[]> {
  const after = [chat.clearedAt, options.since].filter((d) => d instanceof Date).sort((a, b) => b.getTime() - a.getTime())[0];
  const rows = await db.supportMessage.findMany({
    where: { chatId: chat.id, ...(after ? { createdAt: { gt: after } } : {}), ...(options.since ? { sender: "STAFF" as const } : {}) },
    orderBy: { createdAt: "desc" },
    take: options.take ?? CUSTOMER_MESSAGES,
    include: { staff: { select: { name: true } } },
  });
  return rows.reverse().map((row) => {
    const text: ChatMessage["parts"] = [{ type: "text", text: row.content }];
    if (row.sender === "CUSTOMER") return { id: row.id, role: "user", parts: text };
    if (row.sender === "ASSISTANT") return { id: row.id, role: "assistant", parts: Array.isArray(row.parts) ? (row.parts as unknown as ChatMessage["parts"]) : text };
    return { id: row.id, role: "assistant", parts: text, metadata: { from: "staff", name: firstName(row.staff?.name) ?? "Our team", at: row.createdAt.toISOString() } };
  });
}

/** Store what the customer wrote to ShopBuddy. A question already with the team stays there. */
export async function saveCustomerMessage(db: PrismaClient, chatId: string, text: string) {
  await db.$transaction([
    db.supportMessage.create({ data: { chatId, sender: "CUSTOMER", content: text } }),
    db.supportChat.update({ where: { id: chatId }, data: { mode: "ASSISTANT", lastMessageAt: new Date() } }),
  ]);
}

export async function saveAssistantMessage(db: PrismaClient, chatId: string, message: Pick<ChatMessage, "id" | "parts">) {
  const content = message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("\n")
    .trim();
  await db.$transaction([
    db.supportMessage.create({ data: { id: message.id, chatId, sender: "ASSISTANT", content, parts: message.parts as unknown as Prisma.InputJsonValue } }),
    db.supportChat.update({ where: { id: chatId }, data: { lastMessageAt: new Date() } }),
  ]);
}

/** Put a question ShopBuddy couldn't answer in the staff inbox. The customer can keep chatting with ShopBuddy. */
export async function passToTeam(db: Db, chatId: string, question: string) {
  const now = new Date();
  await db.supportChat.updateMany({ where: { id: chatId, waitingSince: null }, data: { waitingSince: now } });
  await db.supportChat.update({ where: { id: chatId }, data: { status: "WAITING", question, lastMessageAt: now } });
}

/** A message the customer wrote straight to the team (Live Chat). */
export async function messageTeam(db: PrismaClient, chatId: string, text: string) {
  await db.$transaction(async (tx) => {
    await tx.supportMessage.create({ data: { chatId, sender: "CUSTOMER", content: text } });
    await passToTeam(tx, chatId, text);
    await tx.supportChat.update({ where: { id: chatId }, data: { mode: "TEAM" } });
  });
}

const chatNameSchema = z
  .string()
  .trim()
  .max(MAX_CHAT_NAME, `Keep names under ${MAX_CHAT_NAME} characters.`)
  // Like safeName above: these go into ShopBuddy's instructions too.
  .regex(/^[\p{L}\p{M}\p{N} .'’-]*$/u, "Names can have letters, numbers and spaces only.")
  .transform((value) => value.replace(/\s+/g, " ") || null);

export const chatNamesSchema = z.object({ customerName: chatNameSchema, assistantName: chatNameSchema });

/** What the customer likes to be called and what they call ShopBuddy. An empty name goes back to the default. */
export async function setChatNames(db: Db, userId: string, names: z.infer<typeof chatNamesSchema>) {
  return db.supportChat.upsert({ where: { userId }, create: { userId, ...names }, update: names });
}

export async function markChatRead(db: Db, owner: ChatOwner) {
  const key = ownerKey(owner);
  if (key) await db.supportChat.updateMany({ where: key, data: { customerReadAt: new Date() } });
}

/** "New chat": earlier messages disappear for the customer and ShopBuddy; staff keep them. */
export async function clearChat(db: Db, owner: ChatOwner) {
  const key = ownerKey(owner);
  if (!key) return;
  const now = new Date();
  const { count } = await db.supportChat.updateMany({
    where: { ...key, status: { not: "WAITING" } },
    data: { clearedAt: now, customerReadAt: now, mode: "ASSISTANT" },
  });
  if (count === 0 && (await db.supportChat.count({ where: key }))) {
    throw new ConflictError("Our team still has your question. You can start a new chat once they've replied.");
  }
}

// ─── Staff inbox ─────────────────────────────────────────────────────────────

export const INBOX_FILTERS = { open: ["WAITING", "ANSWERED"], waiting: ["WAITING"], resolved: ["RESOLVED"] } as const satisfies Record<string, readonly SupportChatStatus[]>;
export type InboxFilter = keyof typeof INBOX_FILTERS;

/** The person's name, email and phone as staff see them: what they typed in the Live Chat form first, then the account's. */
const contactSelect = { contactName: true, contactPhone: true, user: { select: { id: true, name: true, email: true, profile: { select: { phone: true } } } } } as const satisfies Prisma.SupportChatSelect;

function chatPerson(chat: Prisma.SupportChatGetPayload<{ select: typeof contactSelect }>) {
  return {
    name: chat.contactName ?? chat.user?.name ?? "Visitor",
    phone: chat.contactPhone ?? chat.user?.profile?.phone ?? null,
    email: chat.user?.email ?? null,
    userId: chat.user?.id ?? null,
  };
}

/** Who is waiting and what they asked, for the email to staff. Null when nobody is waiting (any more). */
export async function getWaitingQuestion(db: Db, chatId: string) {
  const chat = await db.supportChat.findUnique({ where: { id: chatId }, select: { status: true, question: true, ...contactSelect } });
  return chat?.status === "WAITING" && chat.question ? { ...chatPerson(chat), question: chat.question } : null;
}

export async function listInboxChats(db: Db, options: { filter: InboxFilter; page: number; pageSize: number }) {
  const where = { status: { in: [...INBOX_FILTERS[options.filter]] } };
  const [rows, total] = await Promise.all([
    db.supportChat.findMany({
      where,
      // The status enum sorts WAITING before ANSWERED, so customers still waiting come first.
      orderBy: [{ status: "asc" }, { lastMessageAt: "desc" }],
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
      select: { id: true, status: true, question: true, waitingSince: true, lastMessageAt: true, ...contactSelect },
    }),
    db.supportChat.count({ where }),
  ]);
  return {
    rows: rows.map((row) => ({ id: row.id, status: row.status, question: row.question, waitingSince: row.waitingSince, lastMessageAt: row.lastMessageAt, person: chatPerson(row) })),
    total,
  };
}

export async function getInboxChat(db: Db, id: string) {
  const chat = await db.supportChat.findFirst({
    where: { id, status: { not: "ASSISTANT_ONLY" } },
    select: { id: true, status: true, customerName: true, assistantName: true, ...contactSelect },
  });
  if (!chat) return null;
  const rows = await db.supportMessage.findMany({
    where: { chatId: chat.id },
    orderBy: { createdAt: "desc" },
    take: STAFF_MESSAGES,
    include: { staff: { select: { name: true } } },
  });
  const messages = rows.reverse().map((row) => ({
    id: row.id,
    sender: row.sender,
    staffName: row.staff?.name ?? null,
    content: row.content,
    at: row.createdAt,
    /** The question ShopBuddy passed on with this reply, if it did. */
    handoff: handoffQuestion(row.parts),
  }));
  return { id: chat.id, status: chat.status, customerName: chat.customerName, assistantName: chat.assistantName, person: chatPerson(chat), messages };
}

function handoffQuestion(parts: Prisma.JsonValue): string | null {
  for (const part of Array.isArray(parts) ? (parts as unknown as ChatMessage["parts"]) : []) {
    if (part.type === "data-handoff") return part.data.question;
  }
  return null;
}

export function countWaitingChats(db: Db) {
  return db.supportChat.count({ where: { status: "WAITING" } });
}

/** A cheap check for the inbox: how many customers are waiting, and a value that changes whenever a chat does. */
export async function inboxPulse(db: Db) {
  const [waiting, latest] = await Promise.all([
    countWaitingChats(db),
    db.supportChat.aggregate({ where: { status: { not: "ASSISTANT_ONLY" } }, _max: { updatedAt: true } }),
  ]);
  return { waiting, version: latest._max.updatedAt?.toISOString() ?? "" };
}

export const chatReplySchema = z.object({
  id: idSchema,
  reply: z.string().trim().min(1, "Write your reply first.").max(2_000, "Keep the reply under 2,000 characters."),
});

/** Send a staff reply to the customer's chat box. The customer's next message then goes to the team, not the AI. */
export async function replyToChat(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "messages:read");
  const input = chatReplySchema.parse(raw);
  await db.$transaction(async (tx) => {
    const { count } = await tx.supportChat.updateMany({
      where: { id: input.id, status: { not: "ASSISTANT_ONLY" } },
      data: { status: "ANSWERED", mode: "TEAM", waitingSince: null, lastMessageAt: new Date() },
    });
    if (count === 0) throw new NotFoundError("This chat no longer exists.");
    await tx.supportMessage.create({ data: { chatId: input.id, sender: "STAFF", staffId: actor.id, content: input.reply } });
  });
}

/** Close the question and hand the customer back to ShopBuddy. */
export async function resolveChat(db: Db, actor: Actor, id: string) {
  assertPermission(actor, "messages:read");
  const { count } = await db.supportChat.updateMany({
    where: { id, status: { not: "ASSISTANT_ONLY" } },
    data: { status: "RESOLVED", mode: "ASSISTANT", waitingSince: null },
  });
  if (count === 0) throw new NotFoundError("This chat no longer exists.");
  await writeAudit(db, actor, { action: "livechat.resolve", entityType: "SupportChat", entityId: id });
}
