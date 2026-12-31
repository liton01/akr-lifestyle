"use server";

import { refresh } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { idSchema } from "@/lib/validation/common";
import { formToObject, runAction } from "@/server/action";
import { requireActionPermission } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { replyToChat, resolveChat } from "@/server/services/live-chat";

export async function replyToChatAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("messages:read");
    await replyToChat(prisma, actor, formToObject(formData));
    refresh();
    return { ok: true, message: "Reply sent." };
  });
}

export async function resolveChatAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("messages:read");
    await resolveChat(prisma, actor, idSchema.parse(formData.get("id")));
    refresh();
    return { ok: true, message: "Marked as resolved." };
  });
}
