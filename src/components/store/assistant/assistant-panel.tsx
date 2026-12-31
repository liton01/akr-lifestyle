"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { AlertCircle, ArrowUp, Clock, Headset, Loader2, Minus, PencilLine, RotateCcw, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { usePolling } from "@/components/ui/use-polling";
import { MAX_CHAT_MESSAGE, type ChatContact, type ChatMessage, type ChatResponse, type ChatState, type ChatTarget } from "@/lib/live-chat";
import { cn } from "@/lib/utils";
import { AssistantMessage, hasVisibleContent } from "./assistant-message";
import { ChatNamesForm } from "./chat-names-form";
import { ChatContactForm, ChatWelcome, type StoreBrand } from "./chat-start";
import { QUICK_SUGGESTIONS, SUGGESTION_GROUPS } from "./suggestions";

/** How often to look for a reply from the team while the chat is open. */
const CHECK_SECONDS = 4;

const chipClass =
  "inline-flex items-center rounded-full border border-line bg-white px-3 py-1.5 text-[13px] leading-5 text-ink transition-[border-color,background-color,color] hover:border-gold hover:bg-gold/10 hover:text-gold-deep disabled:pointer-events-none disabled:opacity-50";
const headerButtonClass = "grid h-8 w-8 shrink-0 place-items-center rounded-full text-pearl/70 transition-colors hover:bg-pearl/10 hover:text-pearl";

/** The server keeps the conversation: each request carries only the new message and who it is for. */
const transport = new DefaultChatTransport<ChatMessage>({
  api: "/api/assistant",
  prepareSendMessagesRequest: ({ messages, body }) => ({
    body: { text: messages.at(-1)?.parts.map((part) => (part.type === "text" ? part.text : "")).join("") ?? "", to: body?.to },
  }),
});

const SOMETHING_WRONG = "Something went wrong. Please try again.";

function errorText(body: unknown) {
  return body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : SOMETHING_WRONG;
}

/** Turns a failed request into a short message for the customer. */
function friendlyError(error: Error) {
  try {
    return errorText(JSON.parse(error.message));
  } catch {
    return SOMETHING_WRONG; // Not a JSON error body.
  }
}

async function changeChat(change: object): Promise<{ state: ChatState } | { error: string }> {
  try {
    const response = await fetch("/api/assistant", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(change) });
    const body: unknown = await response.json();
    return response.ok ? (body as { state: ChatState }) : { error: errorText(body) };
  } catch {
    return { error: SOMETHING_WRONG };
  }
}

function BotAvatar({ className }: { className?: string }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx", className ?? "h-7 w-7")}>
      <Sparkles className="h-[55%] w-[55%]" strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

function TeamAvatar({ className }: { className?: string }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-onyx text-gold ring-1 ring-gold/40", className ?? "h-7 w-7")}>
      <Headset className="h-[55%] w-[55%]" strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

function TypingIndicator({ name }: { name: string }) {
  return (
    <span className="flex items-center gap-1 py-1.5" role="status" aria-label={`${name} is typing`}>
      <span className="assistant-typing-dot h-1.5 w-1.5 rounded-full bg-gold-dark" />
      <span className="assistant-typing-dot h-1.5 w-1.5 rounded-full bg-gold-dark" />
      <span className="assistant-typing-dot h-1.5 w-1.5 rounded-full bg-gold-dark" />
    </span>
  );
}

/**
 * The chat box. ShopBuddy (the AI) and the store's staff answer in the same conversation; the switch
 * above the message box decides who gets the next message. While a question is with the team, the box
 * checks for their reply every few seconds. A first Live Chat starts with a welcome screen and a short
 * contact form. Visitors without an account can only write to the team.
 */
export function AssistantPanel({
  open,
  target,
  onTargetChange,
  state,
  onState,
  assistantEnabled,
  brand,
  onClose,
}: {
  open: boolean;
  target: ChatTarget;
  onTargetChange: (target: ChatTarget) => void;
  state: ChatState;
  onState: (state: ChatState) => void;
  assistantEnabled: boolean;
  brand: StoreBrand;
  onClose: () => void;
}) {
  const { messages, sendMessage, status, error, setMessages, clearError } = useChat<ChatMessage>({
    id: "shopbuddy",
    transport,
    onData: (part) => {
      if (part.type === "data-state") onState(part.data);
    },
  });
  const [input, setInput] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingNames, setEditingNames] = useState(false);
  const [prefill, setPrefill] = useState<ChatContact | null>(null);
  /** While the contact form is showing: where its back arrow leads. */
  const [formBack, setFormBack] = useState<"welcome" | "assistant" | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";
  const team = target === "team";
  const waiting = state.status === "waiting";
  const canAskAssistant = assistantEnabled && !state.guest;
  // Someone ShopBuddy already passed to the team is in the middle of a chat, so they aren't asked again.
  const starting = team && !state.contact && state.status === "none";

  // What a finished check needs to know about the moment it finishes, not the moment it started.
  const latest = useRef({ busy, messages, state, open });
  useEffect(() => {
    latest.current = { busy, messages, state, open };
  });

  /** Fetches the whole conversation the first time, and later only new replies from the team. */
  const sync = useCallback(
    async (everything: boolean) => {
      const lastReply = latest.current.messages.findLast((message) => message.metadata?.from === "staff")?.metadata?.at;
      const response = await fetch(everything ? "/api/assistant" : `/api/assistant?since=${encodeURIComponent(lastReply ?? new Date(0).toISOString())}`);
      if (!response.ok) throw new Error("The chat could not be loaded.");
      const { messages: incoming, state: next, prefill: known } = (await response.json()) as ChatResponse;
      if (known) setPrefill(known);
      // A reply is being written: adding to the list now would mix the two up, so leave it to the next check.
      if (latest.current.busy) return;
      const shown = new Set(latest.current.messages.map((message) => message.id));
      const fresh = incoming.filter((message) => !shown.has(message.id));
      if (fresh.length) setMessages((current) => [...current, ...fresh]);
      if (!everything && fresh.length) onTargetChange("team");
      else if (next.status === "resolved" && latest.current.state.status !== "resolved" && canAskAssistant) onTargetChange("assistant");
      onState(next);
      if (next.unread && latest.current.open) {
        const read = await changeChat({ read: true });
        if ("state" in read) onState(read.state);
      }
    },
    [canAskAssistant, onState, onTargetChange, setMessages],
  );

  useEffect(() => {
    if (!open) return;
    let ignore = false;
    sync(!loaded)
      .catch(() => {
        if (ignore) return;
        setNotice("Your earlier messages couldn't be loaded.");
        setPrefill((current) => current ?? { name: "", phone: "" });
      })
      .finally(() => {
        if (!ignore) setLoaded(true);
      });
    return () => {
      ignore = true;
    };
    // Runs when the chat opens; `loaded` only tells the first time from later ones.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sync]);

  usePolling(() => sync(false), open && loaded && !busy && (waiting || state.recent) ? CHECK_SECONDS : null);

  useEffect(() => {
    if (open && loaded) inputRef.current?.focus();
  }, [open, loaded, target, starting]);

  useEffect(() => {
    if (open && messages.length) bottomRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [open, messages, status]);

  function send(text: string) {
    const value = text.trim();
    if (!value || busy || !loaded) return;
    if (error) clearError();
    setNotice(null);
    setEditingNames(false);
    void sendMessage({ text: value }, { body: { to: target } });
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

  async function newChat() {
    const result = await changeChat({ clear: true });
    if ("error" in result) {
      setNotice(result.error);
      return;
    }
    clearError();
    setNotice(null);
    setMessages([]);
    onState(result.state);
    onTargetChange(canAskAssistant ? "assistant" : "team");
  }

  async function startLiveChat(contact: ChatContact) {
    const result = await changeChat({ start: contact });
    if ("error" in result) return result.error;
    setFormBack(null);
    onState(result.state);
    return null;
  }

  function choose(option: ChatTarget) {
    if (option === "team") setFormBack("assistant");
    onTargetChange(option);
  }

  async function saveNames(names: { customerName: string; assistantName: string }) {
    const result = await changeChat({ names });
    if ("error" in result) return result.error;
    onState(result.state);
    setEditingNames(false);
    inputRef.current?.focus();
    return null;
  }

  /** On phones the panel covers the page, so following a link closes it. */
  function handleNavigate() {
    if (window.matchMedia("(max-width: 639px)").matches) onClose();
  }

  if (starting && !formBack) return <ChatWelcome brand={brand} onStart={() => setFormBack("welcome")} onClose={onClose} />;
  if (starting) {
    const goBack = () => {
      if (formBack === "assistant") onTargetChange("assistant");
      setFormBack(null);
    };
    return <ChatContactForm brand={brand} prefill={prefill} onStart={startLiveChat} onBack={goBack} onClose={onClose} />;
  }

  const namesForm = editingNames ? <ChatNamesForm state={state} onSave={saveNames} onCancel={() => setEditingNames(false)} /> : null;

  return (
    <div className="flex h-full flex-col">
      {/* Header: fixed dark, like the site header. */}
      <div className="flex items-center gap-2 bg-onyx px-4 py-3 text-pearl">
        {team ? <TeamAvatar className="h-10 w-10" /> : <BotAvatar className="h-10 w-10" />}
        <div className="ml-1 min-w-0 flex-1 leading-tight">
          <h2 id="shopbuddy-title" className="truncate font-display text-xl font-semibold">
            {team ? "Live Chat" : state.assistantName}
          </h2>
          <p className="flex items-center gap-1.5 text-xs text-pearl/60">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
            {team ? "With our team" : "AI shopping assistant"}
          </p>
        </div>
        {messages.length > 0 && !waiting && (
          <button type="button" onClick={newChat} disabled={busy} aria-label="New chat" title="New chat" className={headerButtonClass}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        {!state.guest && (
          <button type="button" onClick={() => setEditingNames((value) => !value)} aria-expanded={editingNames} aria-label="Change names" title="Change names" className={headerButtonClass}>
            <PencilLine className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Minimise chat" className={headerButtonClass}>
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain bg-ivory/40 [scrollbar-width:thin]" aria-live="polite">
        <div className="space-y-4 px-4 py-5">
          {!loaded && (
            <div className="grid place-items-center py-16 text-gold-deep">
              <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading your chat" />
            </div>
          )}

          {loaded && messages.length === 0 && (
            <section className="assistant-message-in pt-1">
              <div className="text-center">
                {team ? <TeamAvatar className="mx-auto h-12 w-12" /> : <BotAvatar className="mx-auto h-12 w-12 shadow-[var(--shadow-gold)]" />}
                <h3 className="mt-3 font-display text-2xl font-semibold text-ink">Hi {state.customerName}! How can I help?</h3>
                <p className="mx-auto mt-1 max-w-xs text-sm leading-6 text-muted">
                  {team ? "Write to our team below. You can close this chat: their reply will be waiting here." : "Pick a question below, or type your own."}
                </p>
                {!team && !editingNames && (
                  <button type="button" onClick={() => setEditingNames(true)} className="mt-1 text-sm font-medium text-gold-deep underline-offset-4 hover:underline">
                    Give me a name you like
                  </button>
                )}
              </div>
              {namesForm && <div className="mt-4">{namesForm}</div>}
              {!team && (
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
              )}
            </section>
          )}

          {messages.map((message, index) => {
            const isUser = message.role === "user";
            const staff = message.metadata?.from === "staff" ? message.metadata : null;
            const visible = hasVisibleContent(message);
            const isLast = index === messages.length - 1;
            if (!isUser && !visible && !(isLast && busy)) return null;
            return (
              <div key={message.id} className={cn("assistant-message-in flex items-end gap-2", isUser ? "justify-end" : "justify-start")}>
                {!isUser && (staff ? <TeamAvatar /> : <BotAvatar />)}
                <div
                  className={
                    isUser
                      ? "max-w-[85%] rounded-2xl rounded-br-md bg-gradient-to-br from-gold to-gold-dark px-3.5 py-2 text-[15px] leading-relaxed text-onyx shadow-sm"
                      : cn(
                          "min-w-0 max-w-[88%] space-y-2 rounded-2xl rounded-bl-md border bg-white px-3.5 py-2.5 text-[15px] leading-relaxed text-ink shadow-sm",
                          staff ? "border-gold/50" : "border-line",
                        )
                  }
                >
                  {staff && <p className="text-xs font-semibold text-gold-deep">{staff.name === "Our team" ? staff.name : `${staff.name} from our team`}</p>}
                  {visible ? <AssistantMessage message={message} onNavigate={handleNavigate} /> : <TypingIndicator name={state.assistantName} />}
                </div>
              </div>
            );
          })}

          {!team && status === "submitted" && messages.at(-1)?.role === "user" && (
            <div className="assistant-message-in flex items-end gap-2">
              <BotAvatar />
              <div className="rounded-2xl rounded-bl-md border border-line bg-white px-3.5 py-2 shadow-sm">
                <TypingIndicator name={state.assistantName} />
              </div>
            </div>
          )}

          {messages.length > 0 && namesForm}

          {waiting && !busy && (
            <p role="status" className="mx-auto flex w-fit max-w-full items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3.5 py-1.5 text-[13px] text-gold-deep">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              With our team. Their reply will appear here.
            </p>
          )}

          {(error || notice) && (
            <div className="assistant-message-in mx-auto flex w-fit max-w-full items-center gap-2 rounded-2xl border border-danger/25 bg-danger/10 px-3.5 py-1.5 text-sm text-danger" role="alert">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {error ? friendlyError(error) : notice}
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="border-t border-line bg-white px-3 pb-2.5 pt-3">
        {/* Once a chat has started, keep a few common questions one tap away. */}
        {!team && messages.length > 0 && (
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
        {canAskAssistant && (
          <div role="group" aria-label="Send to" className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-ivory p-1">
            {(["assistant", "team"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={target === option}
                onClick={() => choose(option)}
                disabled={busy}
                className={cn(
                  "flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-medium transition-colors",
                  target === option ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink",
                )}
              >
                {option === "assistant" ? <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Headset className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span className="truncate">{option === "assistant" ? state.assistantName : "Our team"}</span>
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
            maxLength={MAX_CHAT_MESSAGE}
            placeholder={team ? "Write to our team…" : `Ask ${state.assistantName} anything…`}
            aria-label={team ? "Message our team" : `Message ${state.assistantName}`}
            className="max-h-28 min-h-9 flex-1 resize-none bg-transparent py-2 text-[15px] leading-5 text-ink outline-none [field-sizing:content] placeholder:text-muted"
          />
          <button
            type="submit"
            disabled={busy || !loaded || !input.trim()}
            aria-label="Send message"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-gold to-gold-dark text-onyx transition hover:brightness-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowUp className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />}
          </button>
        </div>
        <p className="mt-1.5 text-center text-[11px] text-muted">{team ? "Our team can read this whole chat." : "AI can make mistakes. Our team may read this chat."}</p>
      </form>
    </div>
  );
}
