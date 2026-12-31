import type { UIMessage } from "ai";

/** Shapes shared by the live chat's API routes and the chat box. */

export const DEFAULT_ASSISTANT_NAME = "ShopBuddy";
export const MAX_CHAT_MESSAGE = 1_000;
export const MAX_CHAT_NAME = 30;

/** Who receives the customer's next message: ShopBuddy (the AI) or the store's staff. */
export type ChatTarget = "assistant" | "team";

/** The name and mobile number asked for before a Live Chat starts. */
export type ChatContact = { name: string; phone: string };

export type ChatState = {
  /** A visitor without an account: Live Chat only, because ShopBuddy looks up the customer's own orders. */
  guest: boolean;
  contact: ChatContact | null;
  target: ChatTarget;
  /** Where the customer's question to the team stands; "none" when nothing was passed on. */
  status: "none" | "waiting" | "answered" | "resolved";
  /** Replies from staff the customer hasn't seen yet. */
  unread: number;
  /** The team was in this chat within the last hour, so another reply may arrive soon. */
  recent: boolean;
  /** What to call the customer, and the name the customer gave the AI. */
  customerName: string;
  assistantName: string;
};

/** Set on messages written by a member of staff. */
export type ChatMetadata = { from: "staff"; name: string; at: string };

export type ChatData = {
  /** The chat's new state, sent with every reply and never stored. */
  state: ChatState;
  /** A question that was passed to the team. */
  handoff: { question: string };
};

export type ChatMessage = UIMessage<ChatMetadata | undefined, ChatData>;

/** `prefill` is what the account already knows, for the Live Chat form. */
export type ChatResponse = { messages: ChatMessage[]; state: ChatState; prefill?: ChatContact };
