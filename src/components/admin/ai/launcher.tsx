"use client";

import type { Role } from "@prisma/client";
import type { UIMessage } from "ai";
import { ArrowLeft, History, Loader2, Maximize2, MessageSquarePlus, Sparkles, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

const AiChat = dynamic(() => import("./chat").then((m) => m.AiChat), {
  ssr: false,
  loading: () => (
    <div className="grid h-full place-items-center text-gold-deep">
      <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading AKR AI" />
    </div>
  ),
});

type ConversationItem = { id: string; title: string; lastMessageAt: string; messageCount: number };

/**
 * AKR AI in the admin panel: a floating button that opens a chat side panel on every admin page
 * the user can reach. The panel stays mounted once opened, so a conversation survives navigation.
 */
export function AiLauncher({ role, firstName, showSuggestions }: { role: Role; firstName: string; showSuggestions: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [session, setSession] = useState<{ key: string; id: string | null; title: string; messages?: UIMessage[] }>({ key: "new-0", id: null, title: "New conversation" });
  const [history, setHistory] = useState<ConversationItem[] | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const counter = useRef(0);

  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (view !== "history" || !open) return;
    let active = true;
    fetch("/api/ai/conversations", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return (await r.json()) as { conversations: ConversationItem[] };
      })
      .then((body) => active && (setHistory(body.conversations), setHistoryError(null)))
      .catch(() => active && setHistoryError("Couldn't load your conversations."));
    return () => {
      active = false;
    };
  }, [view, open]);

  // The full-page chat already shows AKR AI.
  if (pathname.startsWith("/admin/ai/chat")) return null;

  function newChat() {
    counter.current += 1;
    setSession({ key: `new-${counter.current}`, id: null, title: "New conversation" });
    setView("chat");
  }

  async function openConversation(id: string) {
    setLoadingId(id);
    try {
      const response = await fetch(`/api/ai/conversations/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const body = (await response.json()) as { id: string; title: string; messages: UIMessage[] };
      counter.current += 1;
      setSession({ key: `c-${body.id}-${counter.current}`, id: body.id, title: body.title, messages: body.messages });
      setView("chat");
    } catch {
      setHistoryError("Couldn't open that conversation.");
    } finally {
      setLoadingId(null);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  }

  const fullPageHref = session.id ? `/admin/ai/chat/${session.id}` : "/admin/ai/chat";

  return (
    <>
      {loaded ? (
        <div
          role="dialog"
          aria-label="AKR AI assistant"
          hidden={!open}
          onKeyDown={onKeyDown}
          className="assistant-panel-in fixed inset-0 z-50 flex flex-col bg-white shadow-[0_24px_64px_-16px_rgb(23_23_23/0.45)] sm:inset-y-0 sm:left-auto sm:right-0 sm:w-[30rem] sm:border-l sm:border-line"
        >
          <header className="flex items-center gap-2 bg-onyx px-3 py-2.5 text-pearl">
            {view === "history" ? (
              <button type="button" onClick={() => setView("chat")} className="grid h-8 w-8 place-items-center rounded-md hover:bg-pearl/10" aria-label="Back to chat">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0 flex-1 leading-tight">
              <p className="font-display text-lg font-semibold">{view === "history" ? "Conversations" : "AKR AI"}</p>
              {view === "chat" ? <p className="truncate text-[11px] text-pearl/60">{session.title}</p> : null}
            </div>
            <button type="button" onClick={newChat} className="grid h-8 w-8 place-items-center rounded-md text-pearl/80 hover:bg-pearl/10 hover:text-gold" aria-label="New conversation" title="New conversation">
              <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => setView("history")} className={cn("grid h-8 w-8 place-items-center rounded-md hover:bg-pearl/10 hover:text-gold", view === "history" ? "text-gold" : "text-pearl/80")} aria-label="Conversation history" title="History">
              <History className="h-4 w-4" aria-hidden="true" />
            </button>
            <Link href={fullPageHref} onClick={close} className="grid h-8 w-8 place-items-center rounded-md text-pearl/80 hover:bg-pearl/10 hover:text-gold" aria-label="Open the AI dashboard" title="Open full screen">
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            </Link>
            <button type="button" onClick={close} className="grid h-8 w-8 place-items-center rounded-md text-pearl/80 hover:bg-pearl/10" aria-label="Close AKR AI">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>

          <div className="min-h-0 flex-1 bg-[#faf8f3]">
            <div className={cn("h-full", view === "history" && "hidden")}>
              <AiChat
                key={session.key}
                variant="sidebar"
                role={role}
                firstName={firstName}
                conversationId={session.id}
                initialMessages={session.messages}
                showSuggestions={showSuggestions}
                onConversation={(c) => setSession((s) => ({ ...s, id: c.id, title: c.title }))}
                onNavigate={() => {
                  if (window.matchMedia("(max-width: 639px)").matches) close();
                }}
              />
            </div>
            {view === "history" ? (
              <div className="h-full overflow-y-auto p-3">
                {historyError ? <p className="mb-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{historyError}</p> : null}
                {history === null ? (
                  <div className="grid place-items-center py-10 text-gold-deep">
                    <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
                  </div>
                ) : history.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted">No conversations yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {history.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => openConversation(c.id)}
                          className={cn("w-full rounded-lg border bg-white px-3 py-2 text-left transition-colors hover:border-gold", c.id === session.id ? "border-gold" : "border-line")}
                        >
                          <span className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{c.title}</span>
                            {loadingId === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin text-gold-deep" aria-hidden="true" /> : null}
                          </span>
                          <span className="text-[11px] text-muted">
                            {new Date(c.lastMessageAt).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · {c.messageCount} messages
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <Link href="/admin/ai/history" onClick={close} className="mt-3 block text-center text-xs font-medium text-gold-deep hover:underline">
                  Manage conversations
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {!open ? (
        <button
          ref={buttonRef}
          type="button"
          onClick={() => {
            setLoaded(true);
            setOpen(true);
          }}
          aria-label="Open AKR AI assistant"
          // On pages with a fixed bottom action bar (marked data-bottom-bar, e.g. the product form), sit above it so Save/Create stay clickable.
          className="fixed bottom-5 right-5 z-40 [body:has([data-bottom-bar])_&]:bottom-[5.25rem] inline-flex h-12 items-center gap-2 rounded-full bg-onyx pl-2 pr-4 text-sm font-semibold text-pearl shadow-[0_14px_32px_-12px_rgb(23_23_23/0.7)] ring-1 ring-gold/40 transition hover:-translate-y-0.5 hover:ring-gold"
        >
          <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          AKR AI
        </button>
      ) : null}
    </>
  );
}
