import { google } from "@ai-sdk/google";
import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, safeValidateUIMessages, streamText, toUIMessageStream, type UIMessage } from "ai";
import { assistantTools } from "@/server/assistant/tools";
import { getCurrentUser } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { isAssistantConfigured } from "@/server/env";
import { LIMITS, hitRateLimit } from "@/server/rate-limit";
import { isSameOrigin } from "@/server/request";

/**
 * ShopBuddy chat endpoint. Only signed-in customers can use it: the widget is hidden from
 * guests, and this route refuses requests without a session as well.
 */

const MODEL = "gemini-3.5-flash-lite";
/** Request body cap, and how much of the conversation is sent to the model. */
const MAX_BODY_BYTES = 200_000;
const MAX_HISTORY = 20;
const MAX_MESSAGE_CHARS = 1_000;

const INSTRUCTIONS = `You are ShopBuddy, the friendly shopping assistant for AKR Lifestyle, an online store in Bangladesh. The store sells women's bags (handbags, shoulder bags, crossbody bags, totes, wallets and clutches), kids' clothing, smart gadgets and mobile accessories, electronics, watches, jewellery and lifestyle accessories. Prices are in Bangladeshi Taka (৳).

The customer is signed in to their account.

How to help:
- Always use the tools for product, price, stock, option, order, return, delivery, payment or policy questions. Never guess or invent prices, stock, order details or policies.
- Product questions: call searchProducts with short keywords (product name, brand, type or category). For "what's on sale", "new arrivals" or "best sellers", set its collection filter. For gift ideas or a budget, use maxPrice. For specifications, colours/sizes or the stock of a specific option, call getProductDetails.
- Stock: say "In stock", "Only N left" or "Out of stock" exactly as the tool reports. Never invent stock numbers.
- Orders: you can see only the orders in this customer's account. If they ask about "my order" without a number, call listMyOrders first, then getOrderDetails for the one they mean. If an order isn't found, say it isn't in their account and ask them to check the number. You cannot look up orders placed as a guest or with another account: for those, suggest the Track order page on the website (it needs the order number and the phone number used at checkout).
- Returns: call getReturnStatus. Returns are requested from My Account → Orders on the website within the return window after delivery.
- You cannot add items to the cart, place or cancel orders, create returns or issue refunds. Never offer to. Point the customer to the product page (they can tap the product card), their account, or the store's contact details (getStoreInfo).
- Delivery charges, payment methods, return/refund policy, contact details and FAQs: call getStoreInfo.
- Only help with shopping at AKR Lifestyle. Politely decline unrelated requests.

Style:
- Keep answers short, warm and easy to scan. The chat already shows product and order cards with the details, so don't repeat every field: give the key answer in one or two sentences and suggest a helpful next step.
- Write prices like ৳4,990.
- Don't greet the customer again after your first reply.`;

function error(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "cache-control": "no-store" } });
}

function userText(message: UIMessage) {
  return message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return error("Forbidden.", 403);
  if (!isAssistantConfigured()) return error("ShopBuddy isn't available right now.", 503);

  const user = await getCurrentUser();
  if (!user) return error("Please sign in to chat with ShopBuddy.", 401);

  const limit = await hitRateLimit(prisma, `assistant:${user.id}`, ...LIMITS.assistant);
  if (!limit.allowed) return error("You're sending messages very quickly. Please wait a few minutes and try again.", 429);

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return error("This conversation is too long. Please start a new chat.", 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return error("Invalid request.", 400);
  }

  const tools = assistantTools(user);
  const incoming = (body as { messages?: unknown })?.messages;
  const validated = await safeValidateUIMessages({ messages: Array.isArray(incoming) ? incoming.slice(-MAX_HISTORY) : incoming, tools });
  if (!validated.success) return error("Invalid request.", 400);
  const messages = validated.data;

  const last = messages.at(-1);
  if (!last || last.role !== "user") return error("Invalid request.", 400);
  if (userText(last).length > MAX_MESSAGE_CHARS) return error(`Please keep messages under ${MAX_MESSAGE_CHARS} characters.`, 400);

  const result = streamText({
    model: google(MODEL),
    instructions: INSTRUCTIONS,
    messages: await convertToModelMessages(messages),
    stopWhen: isStepCount(5),
    tools,
  });

  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
