import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { inboxPulse } from "@/server/services/live-chat";

/** GET: how many live chats are waiting for staff, and a version that changes with every new message. */
export async function GET() {
  const headers = { "cache-control": "no-store" };
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401, headers });
  if (!can(user.role, "messages:read")) return Response.json({ error: "You don't have permission for this." }, { status: 403, headers });
  return Response.json(await inboxPulse(prisma), { headers });
}
