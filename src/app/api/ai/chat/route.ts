import { z } from "zod";
import { streamChat } from "@/server/ai/agent";
import { aiStatus } from "@/server/ai/config";
import { errorResponse, idSchema, jsonError, readJson, requireAiUser } from "@/server/ai/guard";
import { getSettings } from "@/server/cache";
import { LIMITS } from "@/server/rate-limit";

/**
 * POST /api/ai/chat: send one message to AKR AI and stream the reply (AI SDK UI message stream).
 * Body: { conversationId?: string | null, message: { text: string } }. A new conversation is
 * created when conversationId is empty; its id is returned in the reply's message metadata.
 */

/** Streaming replies (with tool calls) can take up to the agent's 120-second limit. */
export const maxDuration = 120;

const bodySchema = z.object({
  conversationId: idSchema.nullable().optional(),
  message: z.object({ text: z.string().trim().min(1, "Type a message.").max(4_000, "Please keep messages under 4,000 characters.") }),
});

export async function POST(request: Request) {
  const guard = await requireAiUser(request, { mutate: true, rateLimit: ["ai-chat", ...LIMITS.aiChat] });
  if (!guard.ok) return guard.response;
  const status = aiStatus((await getSettings()).ai);
  if (!status.available) return jsonError(status.reason ?? "AKR AI is not available.", 503);

  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;

  try {
    return await streamChat({ request, user: guard.user, conversationId: body.data.conversationId ?? null, text: body.data.message.text });
  } catch (error) {
    return errorResponse(error);
  }
}
