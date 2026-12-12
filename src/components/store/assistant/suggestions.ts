import { Gift, HelpCircle, Package, ShoppingBag, type LucideIcon } from "lucide-react";

/** A ready-made question: a short label on the chip, and the full question sent to ShopBuddy. */
export type Suggestion = { label: string; prompt: string };

export type SuggestionGroup = { title: string; Icon: LucideIcon; items: Suggestion[] };

/** Questions shown on ShopBuddy's welcome screen, grouped by what customers usually need. */
export const SUGGESTION_GROUPS: SuggestionGroup[] = [
  {
    title: "Shop",
    Icon: ShoppingBag,
    items: [
      { label: "Trending handbags", prompt: "Show me your trending handbags." },
      { label: "Crossbody bags under ৳2,500", prompt: "Show me crossbody bags under ৳2,500." },
      { label: "Totes for work", prompt: "Which tote bags are good for work and can fit a laptop?" },
      { label: "Wallets & clutches", prompt: "Show me your wallets and evening clutches." },
      { label: "What's on sale?", prompt: "What's on sale right now?" },
      { label: "New arrivals", prompt: "Show me your newest arrivals." },
    ],
  },
  {
    title: "Kids & gadgets",
    Icon: Gift,
    items: [
      { label: "Girls' party dresses", prompt: "Show me party dresses for girls." },
      { label: "Baby clothing", prompt: "What baby clothing do you have?" },
      { label: "Power banks", prompt: "Which power banks do you have, and what do they cost?" },
      { label: "Gifts under ৳1,500", prompt: "Suggest some gift ideas under ৳1,500." },
    ],
  },
  {
    title: "My orders",
    Icon: Package,
    items: [
      { label: "Where is my latest order?", prompt: "Where is my latest order?" },
      { label: "My recent orders", prompt: "Show my recent orders." },
      { label: "Can I return my last order?", prompt: "Can I still return my last order?" },
      { label: "My refund status", prompt: "What's the status of my return or refund?" },
    ],
  },
  {
    title: "Help & policies",
    Icon: HelpCircle,
    items: [
      { label: "Delivery charges", prompt: "How much is delivery inside and outside Dhaka?" },
      { label: "Delivery time", prompt: "How long does delivery take?" },
      { label: "Cash on delivery?", prompt: "Do you offer cash on delivery, and which payment methods do you accept?" },
      { label: "Return policy", prompt: "What is your return policy?" },
      { label: "Contact the store", prompt: "How can I contact the store?" },
    ],
  },
];

/** A short mix shown above the message box once a chat has started. */
export const QUICK_SUGGESTIONS: Suggestion[] = [
  { label: "What's on sale?", prompt: "What's on sale right now?" },
  { label: "New arrivals", prompt: "Show me your newest arrivals." },
  { label: "My latest order", prompt: "Where is my latest order?" },
  { label: "Delivery charges", prompt: "How much is delivery inside and outside Dhaka?" },
  { label: "Return policy", prompt: "What is your return policy?" },
  { label: "Contact the store", prompt: "How can I contact the store?" },
];
