"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { AlertCircle, ArrowUp, Loader2, Minus, RotateCcw, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import { AssistantMessage, hasVisibleContent } from "./assistant-message";
import { QUICK_SUGGESTIONS, SUGGESTION_GROUPS } from "./suggestions";

const chipClass =
  "inline-flex items-center rounded-full border border-line bg-white px-3 py-1.5 text-[13px] leading-5 text-ink transition-[border-color,background-color,color] hover:border-gold hover:bg-gold/10 hover:text-gold-deep disabled:pointer-events-none disabled:opacity-50";

const transport = new DefaultChatTransport({ api: "/api/assistant" });

/** Turns a failed request into a short message for the customer. */
function friendlyError(error: Error) {
  try {
    const parsed = JSON.parse(error.message) as { error?: unknown };
    if (typeof parsed.error === "string") return parsed.error;
  } catch {
    // Not a JSON error body.
  }
  return "Something went wrong. Please try again.";
}

export function BotAvatar({ className }: { className?: string }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx", className ?? "h-7 w-7")}>
      <Sparkles className="h-[55%] w-[55%]" strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

function TypingIndicator() {
  return (
    <span className="flex items-center gap-1 py-1.5" role="status" aria-label="ShopBuddy is typing">
      <span className="assistant-typing-dot h-1.5 w-1.5 rounded-full bg-gold-dark" />
      <span className="assistant-typing-dot h-1.5 w-1.5 rounded-full bg-gold-dark" />
      <span className="assistant-typing-dot h-1.5 w-1.5 rounded-full bg-gold-dark" />
    </span>
  );
}

export function AssistantPanel({ open, firstName, onClose }: { open: boolean; firstName: string; onClose: () => void }) {
  const { messages, sendMessage, status, error, setMessages, clearError, stop } = useChat({ id: "shopbuddy", transport });
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (messages.length) bottomRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, status]);

  function send(text: string) {
    const value = text.trim();
    if (!value || busy) return;
    if (error) clearError();
    void sendMessage({ text: value });
    setInput("");
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send(input);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter adds a new line.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(input);
    }
  }

  function newChat() {
    stop();
    setMessages([]);
    clearError();
    setInput("");
    inputRef.current?.focus();
  }

  /** On phones the panel covers the page, so following a link closes it. */
  function handleNavigate() {
    if (window.matchMedia("(max-width: 639px)").matches) onClose();
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header: fixed dark, like the site header. */}
      <div className="flex items-center gap-3 bg-onyx px-4 py-3 text-pearl">
        <BotAvatar className="h-10 w-10" />
        <div className="min-w-0 flex-1 leading-tight">
          <h2 id="shopbuddy-title" className="font-display text-xl font-semibold">
            ShopBuddy
          </h2>
          <p className="flex items-center gap-1.5 text-xs text-pearl/60">
            <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
            AI shopping assistant
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={newChat}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-pearl/15 px-3 text-xs font-medium text-pearl/80 transition-colors hover:border-gold hover:text-gold"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            New chat
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Minimise ShopBuddy"
          className="grid h-8 w-8 place-items-center rounded-full text-pearl/70 transition-colors hover:bg-pearl/10 hover:text-pearl"
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain bg-ivory/40 [scrollbar-width:thin]" aria-live="polite">
        <div className="space-y-4 px-4 py-5">
          {messages.length === 0 && (
            <section className="assistant-message-in pt-1">
              <div className="text-center">
                <BotAvatar className="mx-auto h-12 w-12 shadow-[var(--shadow-gold)]" />
                <h3 className="mt-3 font-display text-2xl font-semibold text-ink">Hi {firstName}! How can I help?</h3>
                <p className="mx-auto mt-1 max-w-xs text-sm leading-6 text-muted">Pick a question below, or type your own.</p>
              </div>
              <div className="mt-5 space-y-4">
                {SUGGESTION_GROUPS.map(({ title, Icon, items }) => (
                  <div key={title} role="group" aria-labelledby={`shopbuddy-group-${title}`}>
                    <p id={`shopbuddy-group-${title}`} className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-deep">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {title}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {items.map(({ label, prompt }) => (
                        <button key={label} type="button" onClick={() => send(prompt)} disabled={busy} className={chipClass}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {messages.map((message, index) => {
            const isUser = message.role === "user";
            const visible = hasVisibleContent(message);
            const isLast = index === messages.length - 1;
            if (!isUser && !visible && !(isLast && busy)) return null;
            return (
              <div key={message.id} className={cn("assistant-message-in flex items-end gap-2", isUser ? "justify-end" : "justify-start")}>
                {!isUser && <BotAvatar />}
                <div
                  className={
                    isUser
                      ? "max-w-[85%] rounded-2xl rounded-br-md bg-gradient-to-br from-gold to-gold-dark px-3.5 py-2 text-[15px] leading-relaxed text-onyx shadow-sm"
                      : "min-w-0 max-w-[88%] space-y-2 rounded-2xl rounded-bl-md border border-line bg-white px-3.5 py-2.5 text-[15px] leading-relaxed text-ink shadow-sm"
                  }
                >
                  {visible ? <AssistantMessage message={message} onNavigate={handleNavigate} /> : <TypingIndicator />}
                </div>
              </div>
            );
          })}

          {status === "submitted" && messages.at(-1)?.role === "user" && (
            <div className="assistant-message-in flex items-end gap-2">
              <BotAvatar />
              <div className="rounded-2xl rounded-bl-md border border-line bg-white px-3.5 py-2 shadow-sm">
                <TypingIndicator />
              </div>
            </div>
          )}

          {error && (
            <div className="assistant-message-in mx-auto flex w-fit max-w-full items-center gap-2 rounded-full border border-danger/25 bg-danger/10 px-3.5 py-1.5 text-sm text-danger" role="alert">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {friendlyError(error)}
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="border-t border-line bg-white px-3 pb-2.5 pt-3">
        {/* Once a chat has started, keep a few common questions one tap away. */}
        {messages.length > 0 && (
          <div
            role="group"
            aria-label="Quick questions"
            className="-mx-3 mb-2.5 flex gap-1.5 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {QUICK_SUGGESTIONS.map(({ label, prompt }) => (
              <button key={label} type="button" onClick={() => send(prompt)} disabled={busy} className={cn(chipClass, "shrink-0 py-1 text-xs")}>
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-white p-1.5 pl-3.5 transition-[border-color,box-shadow] focus-within:border-gold focus-within:shadow-[0_0_0_3px_rgb(198_166_107/0.18)]">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            maxLength={1000}
            placeholder="Ask ShopBuddy anything…"
            aria-label="Message ShopBuddy"
            className="max-h-28 min-h-9 flex-1 resize-none bg-transparent py-2 text-[15px] leading-5 text-ink outline-none [field-sizing:content] placeholder:text-muted"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send message"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-gold to-gold-dark text-onyx transition hover:brightness-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowUp className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />}
          </button>
        </div>
        <p className="mt-1.5 text-center text-[11px] text-muted">ShopBuddy uses live store data but can make mistakes.</p>
      </form>
    </div>
  );
}
