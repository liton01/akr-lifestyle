import "server-only";
import { convertToModelMessages, createIdGenerator, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type UIMessage } from "ai";
import type { CurrentUser } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { describeProviderError, effectiveModel, languageModel } from "./config";
import { buildContext, conversationMessages, createConversation, getOwnConversation, saveMessage, toUIMessage } from "./conversations";
import { buildSystemPrompt } from "./prompts";
import { buildToolSet, toolsForUser, type ToolContext } from "./registry";
import { AI_TOOLS } from "./tools";

/** Hard limit for one reply, including every tool call (the client can also abort). */
const REPLY_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_TOKENS = 3_000;

const messageId = createIdGenerator({ prefix: "aimsg", size: 20 });

export type ChatMetadata = { conversationId: string; title: string; model: string; createdAt?: string };

/**
 * One chat turn: store the user's message, build the context from the database (never from the
 * client), stream the model's reply with the user's permitted tools, and store the reply with
 * its token usage when the stream ends.
 */
export async function streamChat(options: { request: Request; user: CurrentUser; conversationId: string | null; text: string }): Promise<Response> {
  const { user, text } = options;
  const [settings, preference] = await Promise.all([getSettings(), prisma.aiUserPreference.findUnique({ where: { userId: user.id } })]);
  const modelId = effectiveModel(settings.ai, preference?.model);
  const timeZone = settings.general.timeZone || "Asia/Dhaka";

  const conversation = options.conversationId
    ? await getOwnConversation(prisma, user.id, options.conversationId)
    : await createConversation(prisma, user.id, text);
  await saveMessage(prisma, { conversationId: conversation.id, role: "USER", parts: [{ type: "text", text }] });

  const rows = await conversationMessages(prisma, conversation.id, settings.ai.historyMessages);
  const history: UIMessage[] = buildContext(rows.map(toUIMessage));

  const now = new Date();
  const ctx: ToolContext = { db: prisma, user, settings, timeZone, now, conversationId: conversation.id, executionId: null };
  const tools = buildToolSet(AI_TOOLS, ctx);
  const instructions = buildSystemPrompt({
    user,
    toolNames: toolsForUser(AI_TOOLS, user).map((t) => t.name),
    settings,
    language: preference?.language ?? "AUTO",
    now,
  });

  let streamError: string | null = null;
  const result = streamText({
    model: languageModel(settings.ai, modelId),
    instructions,
    messages: await convertToModelMessages(history, { tools, ignoreIncompleteToolCalls: true }),
    tools,
    stopWhen: isStepCount(settings.ai.maxToolSteps + 1),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    abortSignal: AbortSignal.any([options.request.signal, AbortSignal.timeout(REPLY_TIMEOUT_MS)]),
  });

  const metadata: ChatMetadata = { conversationId: conversation.id, title: conversation.title, model: modelId };
  const stream = toUIMessageStream({
    stream: result.stream,
    originalMessages: history,
    generateMessageId: messageId,
    messageMetadata: ({ part }) => (part.type === "start" ? metadata : undefined),
    onError: (error) => {
      console.error("[AKR AI] chat stream error:", error);
      streamError = describeProviderError(error);
      return streamError;
    },
    onEnd: async ({ messages, isAborted }) => {
      const response = messages.at(-1);
      if (!response || response.role !== "assistant" || response.parts.length === 0) return;
      let usage: { inputTokens?: number; outputTokens?: number } = {};
      try {
        usage = await result.totalUsage;
      } catch {
        // Usage is unavailable when the stream failed or was aborted.
      }
      try {
        const saved = await saveMessage(prisma, {
          id: response.id,
          conversationId: conversation.id,
          role: "ASSISTANT",
          parts: response.parts,
          model: modelId,
          inputTokens: usage.inputTokens ?? null,
          outputTokens: usage.outputTokens ?? null,
          finishReason: isAborted ? "aborted" : streamError ? "error" : "stop",
          errorMessage: streamError,
        });
        const toolCallIds = response.parts.flatMap((part) => (part.type.startsWith("tool-") && "toolCallId" in part ? [String(part.toolCallId)] : []));
        if (toolCallIds.length) {
          await prisma.aiToolExecution.updateMany({ where: { conversationId: conversation.id, toolCallId: { in: toolCallIds }, messageId: null }, data: { messageId: saved.id } });
        }
      } catch (error) {
        console.error("[AKR AI] could not save the reply:", error);
      }
    },
  });

  return createUIMessageStreamResponse({ stream, headers: { "cache-control": "no-store" } });
}
