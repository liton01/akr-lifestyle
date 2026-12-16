/**
 * Shapes returned by the staff AI assistant's tools ("AKR AI"). Shared by the server tools and
 * the chat UI, which draws each result by its `view`. Money is in Bangladeshi Taka (whole units,
 * two decimals at most); dates are ISO strings plus a label formatted in the store time zone.
 */

export type ToolResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string; code?: "FORBIDDEN" | "INVALID" | "NOT_FOUND" | "CONFLICT" | "ERROR" };

export type Money = number;

export type PeriodInfo = { key: string; label: string; from: string; to: string };

// ─── Orders ──────────────────────────────────────────────────────────────────

export type OrderActionKind = "confirm" | "process" | "cancel" | "updateStatus";

export type OrderRow = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  placedAt: string;
  placedAtLabel: string;
  total: Money;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  itemCount: number;
  district: string;
  /** Next statuses staff may move this order to (existing state machine). */
  nextStatuses: string[];
  adminUrl: string;
};

export type OrdersView = {
  view: "orders";
  title: string;
  total: number;
  rows: OrderRow[];
  period?: PeriodInfo;
  /** True when more orders match than are shown. */
  truncated: boolean;
};

export type OrderDetailView = {
  view: "orderDetail";
  order: OrderRow & {
    customerEmail: string | null;
    shippingAddress: string;
    deliveryZone: string | null;
    subtotal: Money;
    discount: Money;
    deliveryFee: Money;
    paidAmount: Money;
    refundedAmount: Money;
    courierName: string | null;
    trackingNumber: string | null;
    customerNote: string | null;
    adminNote: string | null;
    paymentDueBy: string | null;
    items: { name: string; variant: string | null; sku: string; quantity: number; returned: number; unitPrice: Money; lineTotal: Money; imageUrl: string | null }[];
    history: { from: string | null; to: string; at: string; note: string | null; by: string }[];
    payments: { method: string; status: string; amount: Money; at: string }[];
    returns: { returnNumber: string; status: string; reason: string }[];
  };
};

export type OrderMatchesView = { view: "orderMatches"; query: string; rows: OrderRow[] };

export type OrderCountsView = {
  view: "orderCounts";
  title: string;
  period?: PeriodInfo;
  counts: { status: string; count: number }[];
  total: number;
};

// ─── Inventory ───────────────────────────────────────────────────────────────

export type StockRow = {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string | null;
  imageUrl: string | null;
  /** Units the store can still sell (stock is deducted when an order is placed). */
  available: number;
  /** Units in placed orders that have not shipped yet. */
  committed: number;
  /** Physically on hand: available + committed. */
  onHand: number;
  reorderLevel: number;
  state: "in" | "low" | "out";
  location: string;
  unitsSold?: number;
  dailyRate?: number;
  daysOfCover?: number | null;
  suggestedReorder?: number;
  adminUrl: string;
};

export type StockView = {
  view: "stock";
  title: string;
  total: number;
  rows: StockRow[];
  truncated: boolean;
  period?: PeriodInfo;
  note?: string;
};

export type StockHistoryView = {
  view: "stockHistory";
  title: string;
  rows: { at: string; sku: string; productName: string; type: string; change: number; before: number; after: number; reason: string | null; reference: string | null; by: string }[];
  total: number;
};

export type InventoryValuationView = {
  view: "valuation";
  skuCount: number;
  totalUnits: number;
  inStock: number;
  lowStock: number;
  outOfStock: number;
  retailValue: Money;
  /** Only for users allowed to see cost prices. */
  costValue: Money | null;
  committedUnits: number;
  location: string;
  /** Extra tables for the full inventory report (low stock, out of stock). */
  lists?: { title: string; rows: StockRow[]; total: number }[];
};

// ─── Sales and finance ───────────────────────────────────────────────────────

export type SalesSummaryData = {
  grossSales: Money;
  ordersPlaced: number;
  averageOrderValue: Money;
  completedSales: Money;
  completedOrders: number;
  refunds: Money;
  netSales: Money;
  cancelledOrders: number;
  cancelledValue: Money;
};

export type SalesView = {
  view: "sales";
  title: string;
  period: PeriodInfo;
  summary: SalesSummaryData;
  trend?: { day: string; orders: number; gross: Money }[];
  /** Included in the full sales report. */
  topProducts?: { productName: string; units: number; revenue: Money }[];
  paymentMethods?: { method: string; orders: number; total: Money }[];
};

export type SalesComparisonView = {
  view: "salesComparison";
  current: { period: PeriodInfo; summary: SalesSummaryData };
  previous: { period: PeriodInfo; summary: SalesSummaryData };
  changes: { metric: string; current: Money | number; previous: Money | number; changePercent: number | null }[];
};

export type TopProductsView = { view: "topProducts"; period: PeriodInfo; rows: { productName: string; units: number; revenue: Money }[] };
export type TopCustomersView = { view: "topCustomers"; period: PeriodInfo; rows: { name: string; phone: string; isGuest: boolean; orders: number; spent: Money; lastOrder: string }[] };
export type CategorySalesView = { view: "categorySales"; period: PeriodInfo; rows: { category: string; parent: string | null; units: number; revenue: Money; orders: number }[] };

export type PaymentsView = {
  view: "payments";
  period: PeriodInfo;
  collectedTotal: Money;
  collected: { method: string; payments: number; amount: Money }[];
  refunds: Money;
  outstandingTotal: Money;
  outstandingOrders: number;
  outstanding: { method: string; paymentStatus: string; orders: number; amount: Money }[];
};

export type ProfitView = {
  view: "profit";
  period: PeriodInfo;
  lines: { key: string; label: string; value: Money | null; note: string }[];
  costCoverage: { linesSold: number; linesMissingCost: number };
  available: { grossProfit: boolean; netProfit: boolean };
};

export type BusinessSummaryView = {
  view: "businessSummary";
  today: SalesSummaryData | null;
  month: SalesSummaryData | null;
  orderCounts: { status: string; count: number }[];
  stock: { skuCount: number; inStock: number; lowStock: number; outOfStock: number };
  lowStock: { productName: string; sku: string; quantity: number; reorderLevel: number }[];
  catalog: { activeProducts: number; customers: number | null; liveDiscounts: number; activeCoupons: number };
  purchases: { available: false; note: string };
};

// ─── Actions ─────────────────────────────────────────────────────────────────

export type ApprovalView = {
  view: "approval";
  approvalId: string;
  status: string;
  actionType: string;
  title: string;
  summary: string;
  entity: { type: string; id: string; label: string; adminUrl: string };
  details: { label: string; value: string }[];
  warnings: string[];
  expiresAt: string;
  /** True when an identical request was already waiting, so no new one was created. */
  reused: boolean;
};

export type AnyToolView =
  | OrdersView
  | OrderDetailView
  | OrderMatchesView
  | OrderCountsView
  | StockView
  | StockHistoryView
  | InventoryValuationView
  | SalesView
  | SalesComparisonView
  | TopProductsView
  | TopCustomersView
  | CategorySalesView
  | PaymentsView
  | ProfitView
  | BusinessSummaryView
  | ApprovalView;

/** Result of approving/rejecting an AI action (approval API). */
export type ApprovalDecisionResult = {
  approvalId: string;
  status: string;
  message: string;
  result?: { label: string; value: string }[];
};
