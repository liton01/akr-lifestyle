import { listConversations } from "@/server/ai/conversations";
import { requireAiUser } from "@/server/ai/guard";
import { prisma } from "@/server/db";

/** GET /api/ai/conversations?q=&page=: the signed-in user's own conversations, newest activity first. */
export async function GET(request: Request) {
  const guard = await requireAiUser(request);
  if (!guard.ok) return guard.response;
  const params = new URL(request.url).searchParams;
  const page = Math.min(Math.max(Number.parseInt(params.get("page") ?? "1", 10) || 1, 1), 500);
  const q = params.get("q")?.trim().slice(0, 80) || undefined;
  const { rows, total } = await listConversations(prisma, guard.user.id, { q, page, pageSize: 30 });
  return Response.json(
    {
      total,
      page,
      conversations: rows.map((c) => ({ id: c.id, title: c.title, model: c.model, lastMessageAt: c.lastMessageAt.toISOString(), messageCount: c._count.messages })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
