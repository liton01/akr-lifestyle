import type { Permission } from "@/lib/permissions";

/** Suggested questions, shown only to staff whose permissions let them get an answer. */
export type AiSuggestion = { label: string; prompt: string; permission: Permission };
export type AiSuggestionGroup = { title: string; items: AiSuggestion[] };

export const AI_SUGGESTION_GROUPS: AiSuggestionGroup[] = [
  {
    title: "Orders",
    items: [
      { label: "Pending orders", prompt: "Show all pending orders", permission: "order:read" },
      { label: "Today's orders", prompt: "Show today's orders", permission: "order:read" },
      { label: "Unprocessed orders", prompt: "Show unprocessed orders", permission: "order:read" },
      { label: "Awaiting payment", prompt: "Show orders awaiting payment", permission: "order:read" },
      { label: "Orders by status", prompt: "Count orders by status", permission: "order:read" },
      { label: "আজকের অর্ডার", prompt: "আজকের অর্ডারগুলো দেখাও", permission: "order:read" },
    ],
  },
  {
    title: "Inventory",
    items: [
      { label: "Low stock", prompt: "Which products are low on stock?", permission: "inventory:read" },
      { label: "Out of stock", prompt: "Show out-of-stock products", permission: "inventory:read" },
      { label: "What to restock", prompt: "Which products need restocking?", permission: "inventory:read" },
      { label: "Fast sellers", prompt: "Which products are selling quickly?", permission: "inventory:read" },
      { label: "Inventory value", prompt: "Show inventory valuation", permission: "inventory:read" },
      { label: "স্টক কম", prompt: "কোন পণ্যগুলোর স্টক কম আছে?", permission: "inventory:read" },
    ],
  },
  {
    title: "Sales & finance",
    items: [
      { label: "Today's sales", prompt: "Show today's sales", permission: "dashboard:view-sales" },
      { label: "This month vs last", prompt: "Compare this month with last month", permission: "reports:view" },
      { label: "Best sellers", prompt: "Show best-selling products this month", permission: "reports:view" },
      { label: "Sales by category", prompt: "Show sales by category for the last 30 days", permission: "reports:view" },
      { label: "Payments", prompt: "Show collected and outstanding payments this month", permission: "reports:view" },
      { label: "Profit & loss", prompt: "Show the profit and loss for this month", permission: "product:view-cost" },
      { label: "আজকের বিক্রি", prompt: "আজকের বিক্রি কত?", permission: "dashboard:view-sales" },
    ],
  },
  {
    title: "Reports",
    items: [
      { label: "Business summary", prompt: "Give me a business summary", permission: "dashboard:view" },
      { label: "Sales report", prompt: "Show the sales report for the last 30 days", permission: "reports:view" },
      { label: "Inventory report", prompt: "Show the inventory report", permission: "reports:inventory" },
    ],
  },
];
