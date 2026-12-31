import "server-only";
import { tool } from "ai";
import { z } from "zod";
import type {
  AssistantPrice,
  AssistantProduct,
  AssistantStock,
  MyOrdersResult,
  OrderDetailsResult,
  ProductDetailsResult,
  ReturnStatusResult,
  SearchProductsResult,
  StoreInfoResult,
} from "@/lib/assistant/types";
import type { UnitPrice } from "@/lib/pricing/engine";
import { toMinor, type DecimalLike } from "@/lib/money";
import type { StoreSettings } from "@/lib/settings-schema";
import type { CurrentUser } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { getCustomerOrder } from "@/server/services/orders";
import { loadPricingContext } from "@/server/services/pricing";
import { getProductDetail, searchCatalog, type ProductCardData } from "@/server/services/storefront";

/**
 * ShopBuddy's tools. Apart from sendToTeam, which passes a question to the staff inbox, everything
 * is read-only and goes through the store's own services, so prices, stock and policies match the
 * website exactly. Order and return lookups are scoped
 * to the signed-in customer: they can never reach another customer's orders.
 */

const STORE_DOWN = "The store system isn't reachable right now. Please try again in a moment.";
const ORDER_NOT_FOUND = "I couldn't find that order in your account. Please check the order number.";

async function safely<T>(label: string, run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    console.error(`[ShopBuddy] ${label} failed:`, error);
    return { found: false as const, error: STORE_DOWN };
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const taka = (minor: number) => minor / 100;
const decimalTaka = (value: DecimalLike | null | undefined) => (value === null || value === undefined ? 0 : taka(toMinor(value)));

function toPrice(price: UnitPrice): AssistantPrice {
  return {
    price: taka(price.finalPrice),
    compareAtPrice: price.displayCompareAt === null ? null : taka(price.displayCompareAt),
    discountLabel: price.discountLabel,
    savingsPercent: price.savingsPercent,
  };
}

function plainText(text: string, max: number) {
  const clean = text.replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function orderNumberOf(input: string) {
  const value = input.trim().toUpperCase().replace(/^#/, "");
  return /^[A-Z0-9-]{6,30}$/.test(value) ? value : null;
}

function dateFormatters(settings: StoreSettings) {
  const base = { timeZone: settings.general.timeZone || "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" } as const;
  return {
    date: new Intl.DateTimeFormat("en-GB", base),
    dateTime: new Intl.DateTimeFormat("en-GB", { ...base, hour: "numeric", minute: "2-digit", hour12: true }),
  };
}

function returnWindow(order: { status: string; deliveredAt: Date | null }, settings: StoreSettings, now = new Date()) {
  const days = settings.commerce.returnWindowDays;
  if (order.status !== "DELIVERED" || !order.deliveredAt) return { days, until: null as Date | null, open: false };
  const until = new Date(order.deliveredAt.getTime() + days * 86_400_000);
  return { days, until, open: now.getTime() <= until.getTime() };
}

function fromCard(card: ProductCardData): AssistantProduct {
  return {
    name: card.name,
    slug: card.slug,
    brand: card.brandName,
    category: card.categoryName,
    url: `/product/${card.slug}`,
    imageUrl: card.images[0]?.url ?? null,
    ...toPrice(card.price),
    priceFrom: card.priceFrom,
    stock: { status: card.inStock ? (card.lowStock ? "low" : "in") : "out", left: null },
  };
}

const STOP_WORDS = new Set(["a", "an", "the", "for", "in", "of", "with", "and", "or", "to", "any", "some", "do", "you", "have", "is", "are", "me", "show", "price", "stock", "available"]);

/** The query as typed, then simplified ("Leather Handbags" → "leather handbag"), then its longest word. */
function searchAttempts(term: string) {
  const words = term
    .toLowerCase()
    .split(/[^\p{L}\p{N}&'-]+/u)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w))
    .map((w) => (w.endsWith("ss") ? w : w.endsWith("es") && w.length > 4 ? w.slice(0, -2) : w.endsWith("s") && w.length > 3 ? w.slice(0, -1) : w))
    .slice(0, 5);
  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  return [...new Set([term, words.join(" "), longest ?? ""].filter((q) => q.trim()))];
}

// ─── Products ────────────────────────────────────────────────────────────────

type SearchInput = {
  query?: string;
  minPrice?: number;
  maxPrice?: number;
  inStockOnly?: boolean;
  /** Narrow to products on sale, new arrivals or best sellers (the shop page's own filters). */
  collection?: "sale" | "new" | "bestseller";
};

async function searchProducts(input: SearchInput): Promise<SearchProductsResult> {
  const term = (input.query ?? "").trim().slice(0, 100);
  const ctx = await loadPricingContext(prisma);
  const filters = {
    page: 1,
    pageSize: 12,
    sort: input.collection === "new" ? ("newest" as const) : ("popular" as const),
    onSale: input.collection === "sale",
    flag: input.collection === "new" || input.collection === "bestseller" ? input.collection : undefined,
    inStock: input.inStockOnly ?? false,
    minPrice: input.minPrice === undefined ? null : Math.round(input.minPrice * 100),
    maxPrice: input.maxPrice === undefined ? null : Math.round(input.maxPrice * 100),
  };
  const attempts = term ? searchAttempts(term) : [""];
  for (const q of attempts) {
    const { products } = await searchCatalog(prisma, { ...filters, q: q || undefined }, ctx);
    // The catalogue filters on the regular price; keep only what the customer actually pays within range.
    const matches = products
      .map(fromCard)
      .filter((p) => input.minPrice === undefined || p.price >= input.minPrice)
      .filter((p) => input.maxPrice === undefined || p.price <= input.maxPrice);
    if (matches.length) return { query: term, total: matches.length, products: matches.slice(0, 5) };
  }
  return { query: term, total: 0, products: [] };
}

async function getProductDetails(identifier: string): Promise<ProductDetailsResult> {
  const value = identifier.trim().slice(0, 120);
  if (!value) return { found: false, error: "Tell me which product you mean." };

  const exact = await prisma.product.findFirst({
    where: {
      status: "ACTIVE",
      OR: [
        { slug: value },
        { sku: { equals: value, mode: "insensitive" } },
        { name: { equals: value, mode: "insensitive" } },
        { variants: { some: { sku: { equals: value, mode: "insensitive" } } } },
      ],
    },
    select: { slug: true },
  });
  const slug = exact?.slug ?? (await searchProducts({ query: value })).products[0]?.slug;
  const product = slug ? await getProductDetail(prisma, slug) : null;
  if (!product) return { found: false, error: "No product matches that name or SKU." };

  const variants = product.variants.map((v) => ({
    name: v.name,
    sku: v.sku,
    ...toPrice(v.price),
    stock: { status: v.stockState, left: v.stockState === "low" ? v.stock : null } satisfies AssistantStock,
  }));
  // Like product cards: show the cheapest in-stock option's price.
  const inStock = product.variants.filter((v) => v.stock > 0);
  const pool = inStock.length ? inStock : product.variants;
  const cheapest = pool.reduce((best, v) => (v.price.finalPrice < best.price.finalPrice ? v : best), pool[0]!);
  const totalStock = product.variants.reduce((sum, v) => sum + v.stock, 0);
  const anyLow = product.variants.some((v) => v.stockState === "low");
  const realVariants = product.hasOptions ? variants : [];

  return {
    found: true,
    product: {
      name: product.name,
      slug: product.slug,
      sku: product.sku,
      brand: product.brand?.name ?? null,
      category: product.category.name,
      productType: product.productType,
      url: `/product/${product.slug}`,
      imageUrl: product.images[0]?.url ?? null,
      ...toPrice(cheapest.price),
      priceFrom: new Set(product.variants.map((v) => v.price.finalPrice)).size > 1,
      stock: totalStock <= 0 ? { status: "out", left: null } : !product.hasOptions && anyLow ? { status: "low", left: totalStock } : { status: "in", left: null },
      shortDescription: product.shortDescription,
      description: plainText(product.description ?? "", 700),
      specifications: product.specifications.filter((s) => typeof s?.label === "string" && typeof s?.value === "string").slice(0, 12),
      variants: realVariants,
      isNewArrival: product.isNewArrival,
      isBestSeller: product.isBestSeller,
    },
  };
}

// ─── Orders and returns (the signed-in customer's own only) ──────────────────

async function listMyOrders(userId: string): Promise<MyOrdersResult> {
  const [settings, orders] = await Promise.all([
    getSettings(),
    prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        orderNumber: true,
        status: true,
        createdAt: true,
        total: true,
        _count: { select: { items: true } },
        items: { orderBy: { createdAt: "asc" }, take: 1, select: { productName: true, imageUrl: true } },
      },
    }),
  ]);
  const { date } = dateFormatters(settings);
  return {
    orders: orders.map((o) => ({
      orderNumber: o.orderNumber,
      status: o.status,
      placedAt: date.format(o.createdAt),
      total: decimalTaka(o.total),
      itemCount: o._count.items,
      firstItem: o.items[0]?.productName ?? null,
      imageUrl: o.items[0]?.imageUrl ?? null,
      url: `/account/orders/${o.orderNumber}`,
    })),
  };
}

async function getOrderDetails(userId: string, orderNumber: string): Promise<OrderDetailsResult> {
  const number = orderNumberOf(orderNumber);
  if (!number) return { found: false, error: "That doesn't look like a valid order number." };
  const [settings, order] = await Promise.all([getSettings(), getCustomerOrder(prisma, userId, number)]);
  if (!order) return { found: false, error: ORDER_NOT_FOUND };

  const { date, dateTime } = dateFormatters(settings);
  const window = returnWindow(order, settings);
  return {
    found: true,
    order: {
      orderNumber: order.orderNumber,
      url: `/account/orders/${order.orderNumber}`,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod === "COD" ? "Cash on delivery" : "Online payment",
      placedAt: dateTime.format(order.createdAt),
      items: order.items.map((item) => ({
        name: item.productName,
        variant: item.variantName && item.variantName.toLowerCase() !== "default" ? item.variantName : null,
        quantity: item.quantity,
        unitPrice: decimalTaka(item.finalUnitPrice),
        lineTotal: decimalTaka(item.lineTotal),
        imageUrl: item.imageUrl,
      })),
      subtotal: decimalTaka(order.subtotal),
      discount: decimalTaka(order.itemDiscountTotal) + decimalTaka(order.couponDiscount),
      deliveryFee: decimalTaka(order.deliveryFee),
      total: decimalTaka(order.total),
      refundedAmount: decimalTaka(order.refundedAmount),
      district: order.shippingDistrict,
      courierName: order.courierName,
      trackingNumber: order.trackingNumber,
      shippedAt: order.shippedAt ? dateTime.format(order.shippedAt) : null,
      deliveredAt: order.deliveredAt ? dateTime.format(order.deliveredAt) : null,
      cancelledAt: order.cancelledAt ? dateTime.format(order.cancelledAt) : null,
      cancelReason: order.cancelReason,
      history: order.statusHistory.map((h) => ({ status: h.toStatus, at: dateTime.format(h.createdAt) })),
      returnWindowDays: window.days,
      returnEligibleUntil: window.until ? date.format(window.until) : null,
      canRequestReturn: window.open,
      returnCount: order.returnRequests.length,
    },
  };
}

async function getReturnStatus(userId: string, orderNumber: string): Promise<ReturnStatusResult> {
  const number = orderNumberOf(orderNumber);
  if (!number) return { found: false, error: "That doesn't look like a valid order number." };
  const [settings, order] = await Promise.all([getSettings(), getCustomerOrder(prisma, userId, number)]);
  if (!order) return { found: false, error: ORDER_NOT_FOUND };

  const refunds = await prisma.refund.findMany({
    where: { orderId: order.id },
    orderBy: { createdAt: "asc" },
    select: { returnRequestId: true, amount: true, method: true, status: true, completedAt: true },
  });
  const itemsById = new Map(order.items.map((item) => [item.id, item]));
  const { date, dateTime } = dateFormatters(settings);
  const window = returnWindow(order, settings);

  return {
    found: true,
    orderNumber: order.orderNumber,
    orderStatus: order.status,
    url: `/account/orders/${order.orderNumber}`,
    returnWindowDays: window.days,
    returnEligibleUntil: window.until ? date.format(window.until) : null,
    canRequestReturn: window.open,
    returns: order.returnRequests.map((r) => ({
      returnNumber: r.returnNumber,
      status: r.status,
      reason: r.reason,
      requestedAt: dateTime.format(r.createdAt),
      resolvedAt: r.resolvedAt ? dateTime.format(r.resolvedAt) : null,
      items: r.items.map((ri) => {
        const item = itemsById.get(ri.orderItemId);
        const variant = item?.variantName && item.variantName.toLowerCase() !== "default" ? item.variantName : null;
        return { name: item?.productName ?? "Item", variant, quantity: ri.quantity };
      }),
      refunds: refunds
        .filter((f) => f.returnRequestId === r.id)
        .map((f) => ({
          amount: decimalTaka(f.amount),
          method: f.method.replace(/_/g, " ").toLowerCase(),
          status: f.status,
          completedAt: f.completedAt ? dateTime.format(f.completedAt) : null,
        })),
    })),
  };
}

// ─── Store policies ──────────────────────────────────────────────────────────

async function getStoreInfo(): Promise<StoreInfoResult> {
  const [settings, zones] = await Promise.all([
    getSettings(),
    prisma.deliveryZone.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  const { general, commerce, content } = settings;
  const text = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);
  const policy = (value: string | null | undefined) => (text(value) ? plainText(value!, 900) : null);

  return {
    storeName: general.storeName,
    contact: {
      phone: text(general.contactPhone),
      email: text(general.contactEmail),
      whatsapp: text(general.whatsappNumber),
      businessHours: text(general.businessHours),
      address: text(general.businessAddress),
    },
    returnWindowDays: commerce.returnWindowDays,
    payment: { cashOnDelivery: commerce.codEnabled, onlinePayment: commerce.onlinePaymentEnabled },
    freeDeliveryEnabled: commerce.freeDeliveryEnabled,
    deliveryZones: zones.map((z) => ({
      name: z.name,
      fee: decimalTaka(z.fee),
      freeDeliveryFrom: z.freeDeliveryThreshold === null ? null : decimalTaka(z.freeDeliveryThreshold),
      estimatedDays: z.estimatedDays,
      districts: z.districts.slice(0, 20),
      isDefault: z.isDefault,
    })),
    faqs: content.faqs.slice(0, 10).map((f) => ({ question: f.question, answer: plainText(f.answer, 400) })),
    policies: { returns: policy(content.returnPolicy), refunds: policy(content.refundPolicy), shipping: policy(content.shippingPolicy) },
    links: { myOrders: "/account/orders", returnPolicy: "/return-policy", shippingPolicy: "/shipping-policy", contact: "/contact" },
  };
}

// ─── Tool definitions ────────────────────────────────────────────────────────

const orderNumberInput = z.object({
  orderNumber: z.string().max(40).describe("Order number from the customer's account, e.g. AKR261016-ABCDE"),
});

export function assistantTools(user: CurrentUser, options: { onHandOff: (question: string) => Promise<void> }) {
  return {
    searchProducts: tool({
      description:
        "Search the AKR Lifestyle catalogue. Returns matching products with the current price (including sales and promotions), stock status, brand and category.",
      inputSchema: z.object({
        query: z.string().max(100).describe("Short keywords, e.g. 'crossbody bag', 'tote', 'party dress', 'power bank'. Empty for best sellers."),
        maxPrice: z.number().positive().optional().describe("Maximum price in BDT"),
        minPrice: z.number().nonnegative().optional().describe("Minimum price in BDT"),
        inStockOnly: z.boolean().optional().describe("Only show products that are in stock"),
        collection: z
          .enum(["sale", "new", "bestseller"])
          .optional()
          .describe("Only products on sale ('sale'), new arrivals ('new') or best sellers ('bestseller'). Use with an empty query to list them all."),
      }),
      execute: (input) => safely("searchProducts", () => searchProducts(input)),
    }),
    getProductDetails: tool({
      description: "Full details of one product: description, specifications, and every option (colour/size) with its own price and stock.",
      inputSchema: z.object({ product: z.string().max(120).describe("The product's exact name, SKU or slug (from searchProducts if possible)") }),
      execute: ({ product }) => safely("getProductDetails", () => getProductDetails(product)),
    }),
    listMyOrders: tool({
      description: "The signed-in customer's five most recent orders with their status, date and total.",
      inputSchema: z.object({}),
      execute: () => safely("listMyOrders", () => listMyOrders(user.id)),
    }),
    getOrderDetails: tool({
      description: "Status, items, payment, courier/tracking number and return eligibility of one of the signed-in customer's orders.",
      inputSchema: orderNumberInput,
      execute: ({ orderNumber }) => safely("getOrderDetails", () => getOrderDetails(user.id, orderNumber)),
    }),
    getReturnStatus: tool({
      description: "Return requests and refunds for one of the signed-in customer's orders, and whether a return can still be requested.",
      inputSchema: orderNumberInput,
      execute: ({ orderNumber }) => safely("getReturnStatus", () => getReturnStatus(user.id, orderNumber)),
    }),
    getStoreInfo: tool({
      description: "Store policies and info: delivery zones and charges, free delivery thresholds, payment methods, return window, return/refund/shipping policy, FAQs and contact details.",
      inputSchema: z.object({}),
      execute: () => safely("getStoreInfo", () => getStoreInfo()),
    }),
    sendToTeam: tool({
      description:
        "Pass the customer's question to the store's staff, who reply in this same chat. Use it when the other tools don't have the answer, when only staff can do what the customer needs, or when the customer asks for a person.",
      inputSchema: z.object({
        question: z
          .string()
          .min(1)
          .max(500)
          .describe('The question in the customer\'s own words and language, as they would write it to the staff, but clear without reading the chat. Include the product or order number it is about. For example "আমার অর্ডারের ঘড়িটা ভাঙা এসেছে, কী করব?" or "Can you engrave my name on the Celeste clutch?", not "Customer asks about engraving".'),
      }),
      execute: ({ question }) =>
        safely("sendToTeam", async () => {
          await options.onHandOff(question.trim());
          return { sent: true as const };
        }),
    }),
  };
}
