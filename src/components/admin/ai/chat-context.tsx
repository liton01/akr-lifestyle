"use client";

import { createContext, useContext } from "react";

/** What result views inside a chat can do: ask the assistant a follow-up, and which actions to offer. */
export type AiChatActions = {
  send: (text: string) => void;
  busy: boolean;
  canUpdateOrders: boolean;
  canAdjustStock: boolean;
  /** Called after a link inside the chat is followed (the sidebar closes on small screens). */
  onNavigate?: () => void;
};

export const AiChatContext = createContext<AiChatActions>({ send: () => {}, busy: false, canUpdateOrders: false, canAdjustStock: false });

export function useAiChat() {
  return useContext(AiChatContext);
}

export const taka = (amount: number | null | undefined) => (amount === null || amount === undefined ? "—" : `৳${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);

export const STATUS_TONE: Record<string, "warning" | "info" | "gold" | "success" | "danger" | "neutral"> = {
  PENDING: "warning",
  CONFIRMED: "info",
  PROCESSING: "info",
  PACKED: "info",
  SHIPPED: "gold",
  DELIVERED: "success",
  CANCELLED: "danger",
  RETURNED: "neutral",
  PAID: "success",
  FAILED: "danger",
  REFUNDED: "neutral",
  PARTIALLY_REFUNDED: "neutral",
  EXECUTED: "success",
  APPROVED: "info",
  REJECTED: "neutral",
  EXPIRED: "neutral",
  RUNNING: "info",
  SUCCEEDED: "success",
  DENIED: "danger",
};

export const humanize = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, " ");

/** Friendly "working on it" labels for tool calls in progress. */
export const TOOL_LABELS: Record<string, string> = {
  getPendingOrders: "Checking pending orders",
  getTodayOrders: "Loading today's orders",
  getYesterdayOrders: "Loading yesterday's orders",
  getOrdersByStatus: "Loading orders",
  getUnprocessedOrders: "Finding unprocessed orders",
  getOrdersAwaitingPayment: "Checking unpaid orders",
  searchOrdersByCustomer: "Searching orders",
  getOrderDetails: "Opening the order",
  countOrdersByStatus: "Counting orders",
  getStockBalance: "Checking stock",
  getLowStockProducts: "Finding low stock",
  getOutOfStockProducts: "Finding out-of-stock items",
  getHighestStockProducts: "Ranking stock levels",
  getStockHistory: "Loading stock history",
  getInventoryValuation: "Valuing inventory",
  getFastMovingProducts: "Finding fast sellers",
  getSlowMovingProducts: "Finding slow sellers",
  getRestockRecommendations: "Working out restock needs",
  getTodaySales: "Calculating today's sales",
  getMonthlySales: "Calculating monthly sales",
  getSalesSummary: "Calculating sales",
  compareSalesPeriods: "Comparing periods",
  getTopSellingProducts: "Ranking best sellers",
  getTopCustomers: "Ranking customers",
  getSalesByCategory: "Breaking sales down by category",
  getPaymentSummary: "Checking payments",
  getProfitAndLoss: "Preparing profit and loss",
  getBusinessSummary: "Summarising the business",
  getInventoryReport: "Preparing the inventory report",
  getSalesReport: "Preparing the sales report",
  requestOrderConfirmation: "Checking the order",
  requestOrderProcessing: "Checking the order",
  requestOrderCancellation: "Checking the order",
  requestOrderStatusUpdate: "Checking the order",
  requestStockAdjustment: "Checking the stock",
};
