import type { ContactMessageStatus } from "@prisma/client";
import { z } from "zod";
import { NotFoundError } from "@/lib/errors";
import type { Actor } from "@/lib/permissions";
import { emailSchema, idSchema, optionalTextSchema } from "@/lib/validation/common";
import { writeAudit } from "@/server/audit";
import type { Db } from "@/server/db";
import { sendEmail, type SendResult } from "@/server/notifications";
import { templates } from "@/server/notifications/templates";
import { assertPermission } from "@/server/services/authz";
import { loadStoreSettings } from "@/server/services/settings";

export const contactSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(100),
  email: emailSchema,
  phone: optionalTextSchema(20),
  subject: z.string().trim().min(3, "Enter a subject.").max(150),
  message: z.string().trim().min(10, "Please write at least 10 characters.").max(5000),
  // Honeypot field — must stay empty (bots fill every field).
  website: z.string().max(0, "Invalid submission.").optional().default(""),
});

export async function createContactMessage(db: Db, raw: unknown) {
  const input = contactSchema.parse(raw);
  return db.contactMessage.create({
    data: { name: input.name, email: input.email, phone: input.phone, subject: input.subject, message: input.message },
  });
}

export async function listContactMessages(db: Db, options: { status?: ContactMessageStatus; page: number; pageSize: number }) {
  const where = options.status ? { status: options.status } : { status: { not: "ARCHIVED" as const } };
  const [rows, total] = await Promise.all([
    db.contactMessage.findMany({ where, orderBy: { createdAt: "desc" }, skip: (options.page - 1) * options.pageSize, take: options.pageSize }),
    db.contactMessage.count({ where }),
  ]);
  return { rows, total };
}

export async function setContactMessageStatus(db: Db, actor: Actor, id: string, status: ContactMessageStatus) {
  assertPermission(actor, "messages:read");
  await db.contactMessage.update({ where: { id }, data: { status } });
  await writeAudit(db, actor, { action: "contact.status", entityType: "ContactMessage", entityId: id, metadata: { status } });
}

export const contactReplySchema = z.object({
  id: idSchema,
  reply: z.string().trim().min(2, "Write your reply first.").max(5000, "Keep the reply under 5,000 characters."),
});

const REPLY_ACTION = "contact.reply";

/**
 * Email a staff member's reply to the customer who sent a Contact page message. Replies to the store's
 * contact email. Only a delivered reply is recorded (in the audit log: who, when and the text) and marks
 * a new message as read; otherwise the result tells the caller why nothing went out.
 */
export async function replyToContactMessage(db: Db, actor: Actor, raw: unknown): Promise<SendResult & { to: string }> {
  assertPermission(actor, "messages:read");
  const input = contactReplySchema.parse(raw);
  const message = await db.contactMessage.findUnique({ where: { id: input.id } });
  if (!message) throw new NotFoundError("This message no longer exists.");
  const { general } = await loadStoreSettings(db);
  const sentAt = message.createdAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: general.timeZone });
  const staffName = actor.name.trim().split(/\s+/)[0] || `The ${general.storeName} team`;
  const content = templates.contactReply(general.storeName, { customerName: message.name, subject: message.subject, message: message.message, sentAt }, input.reply, staffName);
  const result = await sendEmail(db, "CONTACT_REPLY", message.email, { ...content, replyTo: general.contactEmail || undefined });
  if (result.status === "SENT") {
    if (message.status === "NEW") await db.contactMessage.update({ where: { id: message.id }, data: { status: "READ" } });
    await writeAudit(db, actor, { action: REPLY_ACTION, entityType: "ContactMessage", entityId: message.id, metadata: { reply: input.reply } });
  }
  return { ...result, to: message.email };
}

export type ContactReply = { id: string; reply: string; by: string; at: Date };

/** Delivered replies for the given messages, oldest first, keyed by message id. */
export async function listContactReplies(db: Db, messageIds: string[]): Promise<Map<string, ContactReply[]>> {
  const replies = new Map<string, ContactReply[]>();
  if (messageIds.length === 0) return replies;
  const rows = await db.auditLog.findMany({
    where: { entityType: "ContactMessage", action: REPLY_ACTION, entityId: { in: messageIds } },
    orderBy: { createdAt: "asc" },
    select: { id: true, entityId: true, metadata: true, createdAt: true, actorEmail: true, actor: { select: { name: true } } },
  });
  for (const row of rows) {
    const metadata = row.metadata;
    const reply = metadata && typeof metadata === "object" && !Array.isArray(metadata) && typeof metadata.reply === "string" ? metadata.reply : null;
    if (!row.entityId || reply === null) continue;
    const list = replies.get(row.entityId) ?? [];
    list.push({ id: row.id, reply, by: row.actor?.name ?? row.actorEmail ?? "Staff", at: row.createdAt });
    replies.set(row.entityId, list);
  }
  return replies;
}
