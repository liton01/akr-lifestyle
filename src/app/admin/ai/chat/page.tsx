import { AiChatWorkspace } from "@/components/admin/ai/chat-workspace";
import { firstParam } from "@/lib/utils";
import { listConversations } from "@/server/ai/conversations";
import { requireStaffPage } from "@/server/auth/session";
import { prisma } from "@/server/db";

export const metadata = { title: "Chat" };

export default async function AiChatPage({ searchParams }: PageProps<"/admin/ai/chat">) {
  const user = await requireStaffPage("ai:use", "/admin/ai/chat");
  const q = firstParam((await searchParams).q)?.trim().slice(0, 500) || null;
  const { rows } = await listConversations(prisma, user.id, { page: 1, pageSize: 40 });
  return (
    <AiChatWorkspace
      key={q ?? "new"}
      role={user.role}
      firstName={user.name.trim().split(/\s+/)[0] || "there"}
      conversation={null}
      conversations={rows.map((c) => ({ id: c.id, title: c.title, lastMessageAt: c.lastMessageAt.toISOString() }))}
      initialPrompt={q}
      showSuggestions={(await prisma.aiUserPreference.findUnique({ where: { userId: user.id }, select: { showSuggestions: true } }))?.showSuggestions ?? true}
    />
  );
}
