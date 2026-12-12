/**
 * Shapes returned by ShopBuddy's tools, shared by the API route and the chat UI.
 * Money is in Bangladeshi Taka (whole units, not poisha); links are site-relative.
 */

export type AssistantStock = {
  status: "in" | "low" | "out";
  /** Units left, given only when stock is low (the same as the product page). */
  left: number | null;
};

export type AssistantPrice = {
  /** What the customer pays now, after any sale or promotion. */
  price: number;
  /** Price shown struck through, when there is a saving. */
  compareAtPrice: number | null;
  /** e.g. "Sale" or "-10%". */
  discountLabel: string | null;
  savingsPercent: number;
};

export type AssistantProduct = AssistantPrice & {
  name: string;
  slug: string;
  brand: string | null;
  category: string;
  url: string;
  imageUrl: string | null;
  /** True when options have different prices; `price` is then the lowest. */
  priceFrom: boolean;
  stock: AssistantStock;
};

export type SearchProductsResult = { query: string; total: number; products: AssistantProduct[] };

export type AssistantVariant = AssistantPrice & { name: string; sku: string; stock: AssistantStock };

export type ProductDetails = AssistantProduct & {
  sku: string;
  productType: string | null;
  shortDescription: string | null;
  description: string;
  specifications: { label: string; value: string }[];
  variants: AssistantVariant[];
  isNewArrival: boolean;
  isBestSeller: boolean;
};

export type ProductDetailsResult = { found: true; product: ProductDetails } | { found: false; error: string };

export type OrderSummary = {
  orderNumber: string;
  status: string;
  placedAt: string;
  total: number;
  itemCount: number;
  firstItem: string | null;
  imageUrl: string | null;
  url: string;
};

export type MyOrdersResult = { orders: OrderSummary[] };

export type OrderDetails = {
  orderNumber: string;
  url: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  placedAt: string;
  items: { name: string; variant: string | null; quantity: number; unitPrice: number; lineTotal: number; imageUrl: string | null }[];
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  refundedAmount: number;
  district: string;
  courierName: string | null;
  trackingNumber: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  history: { status: string; at: string }[];
  returnWindowDays: number;
  /** Last day a return can be requested, once the order has been delivered. */
  returnEligibleUntil: string | null;
  canRequestReturn: boolean;
  returnCount: number;
};

export type OrderDetailsResult = { found: true; order: OrderDetails } | { found: false; error: string };

export type ReturnDetails = {
  returnNumber: string;
  status: string;
  reason: string;
  requestedAt: string;
  resolvedAt: string | null;
  items: { name: string; variant: string | null; quantity: number }[];
  refunds: { amount: number; method: string; status: string; completedAt: string | null }[];
};

export type ReturnStatusResult =
  | {
      found: true;
      orderNumber: string;
      orderStatus: string;
      url: string;
      returnWindowDays: number;
      returnEligibleUntil: string | null;
      canRequestReturn: boolean;
      returns: ReturnDetails[];
    }
  | { found: false; error: string };

export type StoreInfoResult = {
  storeName: string;
  contact: { phone: string | null; email: string | null; whatsapp: string | null; businessHours: string | null; address: string | null };
  returnWindowDays: number;
  payment: { cashOnDelivery: boolean; onlinePayment: boolean };
  freeDeliveryEnabled: boolean;
  deliveryZones: { name: string; fee: number; freeDeliveryFrom: number | null; estimatedDays: string | null; districts: string[]; isDefault: boolean }[];
  faqs: { question: string; answer: string }[];
  policies: { returns: string | null; refunds: string | null; shipping: string | null };
  links: { myOrders: string; returnPolicy: string; shippingPolicy: string; contact: string };
};

/** Any tool result that failed with a message for the customer. */
export type ToolError = { found: false; error: string };
