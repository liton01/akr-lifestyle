"use client";

import type { Role } from "@prisma/client";
import type { UIMessage } from "ai";
import { MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { AiChat } from "./chat";

type Item = { id: string; title: string; lastMessageAt: string };

/** Full-page AKR AI chat: conversation list + chat. Same agent and API as the floating assistant. */
export function AiChatWorkspace(props: {
  role: Role;
  firstName: string;
  conversation: { id: string; title: string; messages: UIMessage[] } | null;
  conversations: Item[];
  initialPrompt: string | null;
  showSuggestions: boolean;
}) {
  const [items, setItems] = useState(props.conversations);
  const [activeId, setActiveId] = useState<string | null>(props.conversation?.id ?? null);

  return (
    <div className="grid h-[calc(100dvh-15rem)] min-h-[32rem] overflow-hidden rounded-2xl border border-line bg-white shadow-sm lg:grid-cols-[17rem,1fr]">
      <aside className="hidden flex-col border-r border-line bg-[#faf8f3] lg:flex" aria-label="Conversations">
        <div className="p-3">
          <Link href="/admin/ai/chat" className="flex h-10 items-center justify-center gap-2 rounded-lg bg-onyx text-sm font-semibold text-pearl hover:bg-ink-soft">
            <MessageSquarePlus className="h-4 w-4 text-gold" aria-hidden="true" />
            New conversation
          </Link>
        </div>
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3 [scrollbar-width:thin]">
          {items.length === 0 ? <li className="px-3 py-6 text-center text-xs text-muted">No conversations yet.</li> : null}
          {items.map((c) => (
            <li key={c.id}>
              <Link
                href={`/admin/ai/chat/${c.id}`}
                className={cn("block rounded-lg px-3 py-2 text-sm transition-colors", c.id === activeId ? "bg-gold/15 text-ink" : "text-charcoal hover:bg-white")}
              >
                <span className="block truncate font-medium">{c.title}</span>
                <span className="block text-[11px] text-muted">{new Date(c.lastMessageAt).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
              </Link>
            </li>
          ))}
        </ul>
      </aside>
      <section className="min-h-0 bg-[#fdfcf9]" aria-label="Chat">
        <AiChat
          variant="page"
          role={props.role}
          firstName={props.firstName}
          conversationId={props.conversation?.id ?? null}
          initialMessages={props.conversation?.messages}
          initialPrompt={props.initialPrompt}
          showSuggestions={props.showSuggestions}
          onConversation={(c) => {
            setActiveId(c.id);
            setItems((list) => [{ id: c.id, title: c.title, lastMessageAt: new Date().toISOString() }, ...list.filter((i) => i.id !== c.id)]);
            // Keep the address in sync without reloading the chat.
            window.history.replaceState(null, "", `/admin/ai/chat/${c.id}`);
          }}
        />
      </section>
    </div>
  );
}
