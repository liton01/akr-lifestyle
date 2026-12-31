"use client";

import { Send } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { SubmitButton } from "@/components/ui/client";
import { Textarea } from "@/components/ui/form";
import { useActionForm } from "@/components/ui/use-action-form";
import type { ActionResult } from "@/lib/action-result";
import { replyToChatAction } from "@/server/actions/admin/live-chat";

/** The scrolling message list. It jumps to the newest message when the chat opens or one arrives. */
export function ChatThread({ lastMessageId, children }: { lastMessageId: string | null; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [lastMessageId]);
  return (
    <div ref={ref} tabIndex={0} role="log" aria-label="Conversation" className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-ivory/40 px-4 py-5 sm:px-5">
      {children}
    </div>
  );
}

export function ChatReplyForm({ chatId, customerName }: { chatId: string; customerName: string }) {
  const { state, pending, formProps } = useActionForm<ActionResult>(replyToChatAction);
  const [text, setText] = useState("");
  const [handled, setHandled] = useState(state);

  // Empty the box once the reply has gone out (set during render, so no effect is needed).
  if (state !== handled) {
    setHandled(state);
    if (state?.ok) setText("");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter adds a new line.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!pending && text.trim()) event.currentTarget.form?.requestSubmit();
    }
  }

  return (
    <form {...formProps} className="border-t border-line p-4" noValidate>
      <input type="hidden" name="id" value={chatId} />
      <Textarea
        name="reply"
        rows={2}
        maxLength={2000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={`Reply to ${customerName}…`}
        aria-label={`Reply to ${customerName}`}
        className="min-h-0"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <SubmitButton pending={pending} pendingText="Sending…" size="sm">
          <Send className="h-4 w-4" aria-hidden="true" />
          Send
        </SubmitButton>
        {state && !state.ok ? (
          <span role="alert" className="text-sm text-danger">
            {state.message}
          </span>
        ) : (
          <span className="hidden text-xs text-muted sm:inline">Enter sends, Shift+Enter starts a new line.</span>
        )}
      </div>
    </form>
  );
}
