import { PrismaClient } from "@prisma/client";
import { generateText, isStepCount } from "ai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";
import { languageModel, providerKeyConfigured } from "@/server/ai/config";
import { buildSystemPrompt } from "@/server/ai/prompts";
import { buildToolSet, toolsForUser, type ToolContext } from "@/server/ai/registry";
import { AI_TOOLS } from "@/server/ai/tools";
import { placeOrder } from "@/server/services/orders";
import { checkoutInput, createActor, createProduct, fillCart, guestOwner, resetDatabase, seedBasics, SETTINGS } from "./helpers";

/**
 * Opt-in end-to-end check against the real AI provider (costs a few tokens):
 *   AI_LIVE_TEST=1 npx vitest run --project integration tests/integration/ai-live.test.ts
 * Verifies the model picks the right tools, answers from tool data (English and Bangla) and only
 * creates a pending request for a change.
 */
const live = process.env.AI_LIVE_TEST === "1" && providerKeyConfigured(DEFAULT_SETTINGS.ai.provider);
const db = new PrismaClient();
afterAll(() => db.$disconnect());

describe.skipIf(!live)("AKR AI with the live model", () => {
  let ctx: ToolContext;
  let orderNumber = "";

  beforeAll(async () => {
    await resetDatabase(db);
    const admin = await createActor(db, "ADMIN");
    const { child } = await seedBasics(db);
    const { variant } = await createProduct(db, { categoryId: child.id, price: 2450, stock: 4, sku: "NORA-BAG" });
    for (let i = 0; i < 3; i++) {
      const owner = guestOwner();
      await fillCart(db, owner, [{ variantId: variant.id, quantity: 1 }]);
      const { order } = await placeOrder(db, checkoutInput(), { userId: null, owner, settings: SETTINGS, onlinePaymentAvailable: false });
      orderNumber = order.orderNumber;
    }
    ctx = { db, user: { ...admin, emailVerified: true, image: null }, settings: DEFAULT_SETTINGS, timeZone: "Asia/Dhaka", now: new Date(), conversationId: null, executionId: null };
  });

  async function ask(prompt: string) {
    const result = await generateText({
      model: languageModel(DEFAULT_SETTINGS.ai, DEFAULT_SETTINGS.ai.model),
      instructions: buildSystemPrompt({ user: ctx.user, toolNames: toolsForUser(AI_TOOLS, ctx.user).map((t) => t.name), settings: DEFAULT_SETTINGS, language: "AUTO", now: ctx.now }),
      prompt,
      tools: buildToolSet(AI_TOOLS, ctx),
      stopWhen: isStepCount(6),
    });
    return { text: result.text, tools: result.steps.flatMap((s) => s.toolCalls.map((c) => c.toolName)) };
  }

  it("answers an English order question from tool data", async () => {
    const { text, tools } = await ask("How many orders are pending right now?");
    expect(tools.some((t) => t === "getPendingOrders" || t === "countOrdersByStatus")).toBe(true);
    expect(text).toMatch(/3|three/i);
  }, 90_000);

  it("answers a Bangla stock question in Bangla", async () => {
    const { text, tools } = await ask("NORA-BAG এর স্টক কত আছে?");
    expect(tools.some((t) => t === "getStockBalance" || t === "getLowStockProducts")).toBe(true);
    expect(text).toMatch(/[ঀ-৿]/); // Bengali script
    expect(text).toMatch(/1|১/);
  }, 90_000);

  it("only creates a pending request when asked to confirm an order", async () => {
    const { tools } = await ask(`Confirm order ${orderNumber}`);
    expect(tools).toContain("requestOrderConfirmation");
    expect((await db.order.findUniqueOrThrow({ where: { orderNumber } })).status).toBe("PENDING");
    expect(await db.aiActionApproval.count({ where: { status: "PENDING" } })).toBe(1);
  }, 90_000);
});
