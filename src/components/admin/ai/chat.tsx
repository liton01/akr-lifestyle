"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { AlertCircle, ArrowUp, Check, Copy, Loader2, Sparkles, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { AnyToolView, ToolResult } from "@/lib/ai/types";
import { can, type Permission } from "@/lib/permissions";
import type { Role } from "@prisma/client";
import { cn } from "@/lib/utils";
import { AiChatContext, TOOL_LABELS, type AiChatActions } from "./chat-context";
import { Markdown } from "./markdown";
import { AI_SUGGESTION_GROUPS } from "./suggestions";
import { ToolView } from "./tool-views";

type ChatMetadata = { conversationId?: string; title?: string; model?: string };

/** The server keeps the history: each request carries only the new message and the conversation id. */
const transport = new DefaultChatTransport({
  api: "/api/ai/chat",
  prepareSendMessagesRequest: ({ messages, body }) => {
    const last = messages.at(-1);
    const conversationId = typeof body?.conversationId === "string" ? body.conversationId : null;
    return { body: { conversationId, message: { text: last ? textOf(last) : "" } } };
  },
});

export type AiChatProps = {
  variant: "sidebar" | "page";
  role: Role;
  firstName: string;
  conversationId: string | null;
  initialMessages?: UIMessage[];
  /** A question to send straight away (e.g. from a suggestion link). */
  initialPrompt?: string | null;
  showSuggestions?: boolean;
  onConversation?: (conversation: { id: string; title: string }) => void;
  onNavigate?: () => void;
};

function friendlyError(error: Error) {
  try {
    const body = JSON.parse(error.message) as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch {
    // Not a JSON error body.
  }
  return error.message && error.message.length < 200 ? error.message : "Something went wrong. Please try again.";
}

function textOf(message: UIMessage) {
  return message.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("\n")
    .trim();
}

function hasVisible(message: UIMessage) {
  return message.parts.some((p) => (p.type === "text" && p.text.trim()) || p.type.startsWith("tool-"));
}

export function BotMark({ className }: { className?: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx", className ?? "h-7 w-7")}>
      <Sparkles className="h-[55%] w-[55%]" strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard unavailable (e.g. insecure context): nothing to do.
        }
      }}
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:bg-ivory hover:text-ink"
      aria-label="Copy response"
    >
      {copied ? <Check className="h-3 w-3 text-success" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function MessageParts({ message }: { message: UIMessage }) {
  return message.parts.map((part, index) => {
    if (part.type === "text") return part.text.trim() ? <Markdown key={index} text={part.text} /> : null;
    if (!part.type.startsWith("tool-") || !("state" in part)) return null;
    const name = part.type.slice(5);
    if (part.state === "input-streaming" || part.state === "input-available") {
      return (
        <p key={index} className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3 py-1 text-xs font-medium text-gold-deep">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          {TOOL_LABELS[name] ?? "Working"}…
        </p>
      );
    }
    if (part.state === "output-error") {
      return (
        <p key={index} className="inline-flex items-center gap-1.5 rounded-full bg-danger/10 px-3 py-1 text-xs text-danger">
          <AlertCircle className="h-3 w-3" aria-hidden="true" />
          That step failed. Please try again.
        </p>
      );
    }
    if (part.state !== "output-available") return null;
    const result = part.output as ToolResult<AnyToolView> | undefined;
    if (!result) return null;
    if (!result.ok) {
      return (
        <p key={index} className="flex items-start gap-1.5 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          {result.error}
        </p>
      );
    }
    return result.data && typeof result.data === "object" && "view" in result.data ? <ToolView key={index} data={result.data} /> : null;
  });
}

export function AiChat(props: AiChatProps) {
  const conversationRef = useRef<string | null>(props.conversationId);
  const onConversationRef = useRef(props.onConversation);
  useEffect(() => {
    onConversationRef.current = props.onConversation;
  }, [props.onConversation]);

  // useChat starts a fresh, empty chat whenever its id changes. The parent sets conversationId
  // after the first reply (once the server has created the conversation), so the id is fixed for
  // the life of this component; parents remount it with a new key to switch conversations.
  const [chatId] = useState(() => props.conversationId ?? undefined);
  const { messages, sendMessage, status, error, stop, clearError } = useChat({
    id: chatId,
    messages: props.initialMessages,
    transport,
    onFinish: ({ message }) => {
      const meta = message.metadata as ChatMetadata | undefined;
      if (meta?.conversationId && meta.conversationId !== conversationRef.current) {
        conversationRef.current = meta.conversationId;
        onConversationRef.current?.({ id: meta.conversationId, title: meta.title ?? "New conversation" });
      }
    },
  });

  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  function send(text: string) {
    const value = text.trim();
    if (!value || busy) return;
    if (error) clearError();
    void sendMessage({ text: value }, { body: { conversationId: conversationRef.current } });
    setInput("");
  }

  // Send a question passed in from a suggestion link, once.
  const sentInitial = useRef(false);
  useEffect(() => {
    if (props.initialPrompt && !sentInitial.current && messages.length === 0) {
      sentInitial.current = true;
      void sendMessage({ text: props.initialPrompt }, { body: { conversationId: conversationRef.current } });
    }
  }, [props.initialPrompt, messages.length, sendMessage]);

  // Keep the newest message in view while the user is near the bottom.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const actions: AiChatActions = useMemo(
    () => ({ send, busy, canUpdateOrders: can(props.role, "order:update"), canAdjustStock: can(props.role, "inventory:adjust"), onNavigate: props.onNavigate }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busy, props.role, props.onNavigate, error],
  );

  const groups = AI_SUGGESTION_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => can(props.role, i.permission as Permission)) })).filter((g) => g.items.length);
  const sidebar = props.variant === "sidebar";

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    send(input);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(input);
    }
  }

  return (
    <AiChatContext.Provider value={actions}>
      <div className="flex h-full min-h-0 flex-col">
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]" aria-live="polite">
          <div className={cn("mx-auto space-y-5 py-5", sidebar ? "px-4" : "max-w-4xl px-4 sm:px-6")}>
            {messages.length === 0 ? (
              <section className="pt-2">
                <div className="text-center">
                  <BotMark className="mx-auto h-12 w-12 shadow-[var(--shadow-gold)]" />
                  <h2 className="mt-3 font-display text-2xl font-semibold text-ink">Hello {props.firstName}, how can I help?</h2>
                  <p className="mx-auto mt-1 max-w-md text-sm text-muted">Ask about orders, stock, sales and reports in English or বাংলা. I only change things after you approve.</p>
                </div>
                {props.showSuggestions !== false ? (
                  <div className={cn("mt-6 grid gap-4", !sidebar && "sm:grid-cols-2")}>
                    {groups.map((group) => (
                      <div key={group.title}>
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-deep">{group.title}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {group.items.map((item) => (
                            <button
                              key={item.label}
                              type="button"
                              onClick={() => send(item.prompt)}
                              className="rounded-full border border-line bg-white px-3 py-1.5 text-[13px] text-ink transition-colors hover:border-gold hover:bg-gold/10 hover:text-gold-deep"
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {messages.map((message, index) => {
              const isUser = message.role === "user";
              const last = index === messages.length - 1;
              if (!isUser && !hasVisible(message) && !(last && busy)) return null;
              const text = textOf(message);
              return (
                <div key={message.id} className={cn("flex gap-2.5", isUser ? "justify-end" : "justify-start")}>
                  {!isUser ? <BotMark className="mt-0.5 h-7 w-7" /> : null}
                  <div className={cn("min-w-0", isUser ? "max-w-[85%]" : "flex-1")}>
                    {isUser ? (
                      <div className="whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-onyx px-3.5 py-2 text-[15px] leading-relaxed text-pearl">{text}</div>
                    ) : (
                      <div className="space-y-3 text-[15px] leading-relaxed text-ink">
                        {hasVisible(message) ? <MessageParts message={message} /> : <TypingDots />}
                        {text && !(last && busy) ? (
                          <div className="flex justify-end">
                            <CopyButton text={text} />
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {status === "submitted" && messages.at(-1)?.role === "user" ? (
              <div className="flex gap-2.5">
                <BotMark className="mt-0.5 h-7 w-7" />
                <TypingDots />
              </div>
            ) : null}

            {error ? (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/5 px-3 py-2 text-sm text-danger">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {friendlyError(error)}
              </div>
            ) : null}
          </div>
        </div>

        <form onSubmit={onSubmit} className={cn("border-t border-line bg-white", sidebar ? "px-3 pb-3 pt-3" : "px-4 pb-4 pt-3 sm:px-6")}>
          <div className={cn("flex items-end gap-2 rounded-2xl border border-line bg-white p-1.5 pl-3.5 transition-[border-color,box-shadow] focus-within:border-gold focus-within:shadow-[0_0_0_3px_rgb(198_166_107/0.18)]", !sidebar && "mx-auto max-w-4xl")}>
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              maxLength={4000}
              placeholder="Ask AKR AI… (English বা বাংলা)"
              aria-label="Message AKR AI"
              className="max-h-36 min-h-9 flex-1 resize-none bg-transparent py-2 text-[15px] leading-5 text-ink outline-none [field-sizing:content] placeholder:text-muted"
            />
            {busy ? (
              <button type="button" onClick={() => stop()} aria-label="Stop" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-onyx text-pearl hover:bg-ink-soft">
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-gold to-gold-dark text-onyx transition hover:brightness-105 disabled:opacity-40"
              >
                <ArrowUp className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
              </button>
            )}
          </div>
          <p className={cn("mt-1.5 text-center text-[11px] text-muted", !sidebar && "mx-auto max-w-4xl")}>AKR AI reads live store data. Changes only happen after you approve them.</p>
        </form>
      </div>
    </AiChatContext.Provider>
  );
}

function TypingDots() {
  return (
    <span className="flex items-center gap-1 py-2" role="status" aria-label="AKR AI is thinking">
      <span className="assistant-typing-dot h-1.5 w-1.5 rounded-full bg-gold-dark" />
      <span className="assistant-typing-dot h-1.5 w-1.5 rounded-full bg-gold-dark" />
      <span className="assistant-typing-dot h-1.5 w-1.5 rounded-full bg-gold-dark" />
    </span>
  );
}
