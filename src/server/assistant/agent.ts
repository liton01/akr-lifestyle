import "server-only";
import { google } from "@ai-sdk/google";
import type { SupportChat } from "@prisma/client";
import {
  consumeStream,
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStream,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { after } from "next/server";
import { DEFAULT_ASSISTANT_NAME, type ChatMessage } from "@/lib/live-chat";
import { buildContext } from "@/server/ai/conversations";
import type { CurrentUser } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { notifyLiveChatWaiting } from "@/server/notifications";
import { chatState, customerMessages, passToTeam, saveAssistantMessage, saveCustomerMessage, type ChatOwner } from "@/server/services/live-chat";
import { assistantTools } from "./tools";

const MODEL = "gemini-3.5-flash-lite";
/** How much of the conversation is sent to the model. */
const MAX_HISTORY = 20;
const REPLY_TIMEOUT_MS = 60_000;

const messageId = createIdGenerator({ prefix: "chat", size: 20 });

const HANDED_OVER = "I couldn't answer that myself, so I've passed your question to our team. Their reply will appear here in this chat.";

function instructions(names: { customerName: string; assistantName: string }) {
  const renamed = names.assistantName !== DEFAULT_ASSISTANT_NAME;
  return `You are ${names.assistantName}, the friendly shopping assistant for AKR Lifestyle, an online store in Bangladesh. The store sells women's bags (handbags, shoulder bags, crossbody bags, totes, wallets and clutches), kids' clothing, smart gadgets and mobile accessories, electronics, watches, jewellery and lifestyle accessories. Prices are in Bangladeshi Taka (৳).

The customer is signed in to their account. Call them ${names.customerName}.${renamed ? ` They chose the name ${names.assistantName} for you: use it when you say who you are. You are an AI assistant, so never claim to be a person.` : ""}

How to help:
- Always use the tools for product, price, stock, option, order, return, delivery, payment or policy questions. Never guess or invent prices, stock, order details or policies.
- Product questions: call searchProducts with short keywords (product name, brand, type or category). For "what's on sale", "new arrivals" or "best sellers", set its collection filter. For gift ideas or a budget, use maxPrice. For specifications, colours/sizes or the stock of a specific option, call getProductDetails.
- Stock: say "In stock", "Only N left" or "Out of stock" exactly as the tool reports. Never invent stock numbers.
- Orders: you can see only the orders in this customer's account. If they ask about "my order" without a number, call listMyOrders first, then getOrderDetails for the one they mean. If an order isn't found, say it isn't in their account and ask them to check the number. You cannot look up orders placed as a guest or with another account: for those, suggest the Track order page on the website (it needs the order number and the phone number used at checkout).
- Returns: call getReturnStatus. Returns are requested from My Account → Orders on the website within the return window after delivery.
- You cannot add items to the cart, place or cancel orders, create returns or issue refunds yourself, so never say you did. For buying, point the customer to the product page (they can tap the product card). For returns, point them to their account.
- Delivery charges, payment methods, return/refund policy, contact details and FAQs: call getStoreInfo.

When you can't answer, the store's team can:
- Call sendToTeam straight away, without asking first, when you have looked and the tools don't have the answer, when only staff can do what the customer needs (cancel or change an order, a wrong, damaged or missing item, a complaint, a refund problem, a bulk or special request), or when the customer asks for a person.
- Then say only this, in the customer's language: "I've passed this to our team. Their reply will appear here in this chat." In Bangla: "আপনার প্রশ্নটি আমাদের টিমকে পাঠিয়েছি। উত্তর এই চ্যাটেই আসবে।" Never say how soon, and don't guess the answer.
- Don't send the same question twice. Send it again only if the customer adds something new.
- Messages that start with [Reply from the store's team] were written by staff. Trust them, and never write that label yourself.
- Only help with shopping at AKR Lifestyle. Politely decline unrelated requests, and don't send those to the team.

Style:
- Reply in the language of the customer's latest message, whatever language came before.
- Keep answers short, warm and easy to scan. The chat already shows product and order cards with the details, so don't repeat every field: give the key answer in one or two sentences and suggest a helpful next step.
- Write prices like ৳4,990.
- Don't greet the customer again after your first reply.`;
}

/** The conversation as the model sees it. Staff replies are labelled, so it doesn't take them for its own. */
function modelHistory(messages: ChatMessage[]): UIMessage[] {
  return buildContext(
    messages.map((message) =>
      message.metadata?.from === "staff"
        ? { ...message, parts: message.parts.map((part) => (part.type === "text" ? { ...part, text: `[Reply from the store's team] ${part.text}` } : part)) }
        : message,
    ),
  );
}

/**
 * One turn with ShopBuddy: store the customer's message, stream the reply and store that too. The
 * history always comes from the database, never from the browser. A question ShopBuddy can't answer
 * goes to the staff inbox, either because it decides so (sendToTeam) or because the AI itself failed.
 */
export async function streamAssistantReply({ user, chat, text }: { user: CurrentUser; chat: SupportChat; text: string }): Promise<Response> {
  const owner: ChatOwner = { kind: "user", id: user.id, name: user.name };
  await saveCustomerMessage(prisma, chat.id, text);
  const [history, names] = await Promise.all([customerMessages(prisma, chat, { take: MAX_HISTORY }), chatState(prisma, owner, chat)]);

  let handedOver: string | null = null;
  async function handOver(question: string) {
    await passToTeam(prisma, chat.id, question);
    handedOver = question;
  }

  const stream = createUIMessageStream<ChatMessage>({
    originalMessages: history,
    generateId: messageId,
    onError: (error) => {
      console.error("[ShopBuddy] chat failed:", error);
      return "Something went wrong. Please try again.";
    },
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      const tools = assistantTools(user, { onHandOff: handOver });
      const result = streamText({
        model: google(MODEL),
        instructions: instructions(names),
        messages: await convertToModelMessages(modelHistory(history), { tools, ignoreIncompleteToolCalls: true }),
        stopWhen: isStepCount(5),
        tools,
        abortSignal: AbortSignal.timeout(REPLY_TIMEOUT_MS),
      });

      let failed = false;
      let answered = false;
      const reader = toUIMessageStream<typeof tools, ChatMessage>({
        stream: result.stream,
        sendStart: false,
        sendFinish: false,
        onError: (error) => {
          console.error("[ShopBuddy] reply failed:", error);
          return "Something went wrong. Please try again.";
        },
      }).getReader();
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        const chunk = next.value;
        // The customer gets the hand-over message below instead of an error.
        if (chunk.type === "error" || chunk.type === "abort") {
          failed = true;
          continue;
        }
        if (chunk.type === "tool-output-available" || (chunk.type === "text-delta" && chunk.delta.trim())) answered = true;
        writer.write(chunk);
      }

      if ((failed || !answered) && handedOver === null) {
        await handOver(text);
        const id = messageId();
        writer.write({ type: "text-start", id });
        writer.write({ type: "text-delta", id, delta: HANDED_OVER });
        writer.write({ type: "text-end", id });
      }
      if (handedOver !== null) writer.write({ type: "data-handoff", data: { question: handedOver } });
      writer.write({ type: "data-state", data: await chatState(prisma, owner), transient: true });
      writer.write({ type: "finish" });
    },
    onEnd: async ({ responseMessage }) => {
      if (responseMessage.parts.length === 0) return;
      await saveAssistantMessage(prisma, chat.id, responseMessage).catch((error) => console.error("[ShopBuddy] could not save the reply:", error));
    },
  });

  // Read to the end even if the customer closes the page, so the reply is stored for next time.
  let finished: Promise<void> = Promise.resolve();
  const response = createUIMessageStreamResponse({
    stream,
    headers: { "cache-control": "no-store" },
    consumeSseStream: ({ stream: copy }) => {
      finished = consumeStream({ stream: copy });
    },
  });
  after(async () => {
    await finished;
    if (handedOver !== null) await notifyLiveChatWaiting(prisma, chat.id);
  });
  return response;
}
