import { notFound } from "next/navigation";
import { AiChatWorkspace } from "@/components/admin/ai/chat-workspace";
import { NotFoundError } from "@/lib/errors";
import { conversationMessages, getOwnConversation, listConversations, toUIMessage } from "@/server/ai/conversations";
import { requireStaffPage } from "@/server/auth/session";
import { prisma } from "@/server/db";

export const metadata = { title: "Chat" };

export default async function AiConversationPage({ params }: PageProps<"/admin/ai/chat/[id]">) {
  const { id } = await params;
  const user = await requireStaffPage("ai:use", `/admin/ai/chat/${encodeURIComponent(id)}`);
  let conversation;
  try {
    // Only the owner can open a conversation; anyone else gets a 404.
    conversation = await getOwnConversation(prisma, user.id, id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const [messages, list] = await Promise.all([conversationMessages(prisma, conversation.id), listConversations(prisma, user.id, { page: 1, pageSize: 40 })]);
  return (
    <AiChatWorkspace
      key={conversation.id}
      role={user.role}
      firstName={user.name.trim().split(/\s+/)[0] || "there"}
      conversation={{ id: conversation.id, title: conversation.title, messages: messages.map(toUIMessage) }}
      conversations={list.rows.map((c) => ({ id: c.id, title: c.title, lastMessageAt: c.lastMessageAt.toISOString() }))}
      initialPrompt={null}
      showSuggestions={(await prisma.aiUserPreference.findUnique({ where: { userId: user.id }, select: { showSuggestions: true } }))?.showSuggestions ?? true}
    />
  );
}
