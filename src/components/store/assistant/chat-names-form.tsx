"use client";

import { useId, useState, type FormEvent } from "react";
import { MAX_CHAT_NAME, type ChatState } from "@/lib/live-chat";

const inputClass =
  "mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 text-[15px] text-ink outline-none transition-[border-color,box-shadow] placeholder:text-muted focus:border-gold focus:shadow-[0_0_0_3px_rgb(198_166_107/0.18)]";

/** The customer's choice of names: what the assistant is called, and what it calls them. */
export function ChatNamesForm({ state, onSave, onCancel }: { state: ChatState; onSave: (names: { customerName: string; assistantName: string }) => Promise<string | null>; onCancel: () => void }) {
  const id = useId();
  const [assistantName, setAssistantName] = useState(state.assistantName);
  const [customerName, setCustomerName] = useState(state.customerName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(await onSave({ customerName, assistantName }));
    setSaving(false);
  }

  return (
    <form onSubmit={handleSubmit} className="assistant-message-in space-y-3 rounded-2xl border border-line bg-white p-4 text-left shadow-sm">
      <div>
        <label htmlFor={`${id}-assistant`} className="text-sm font-medium text-ink">
          Name your assistant
        </label>
        <input
          id={`${id}-assistant`}
          value={assistantName}
          onChange={(event) => setAssistantName(event.target.value)}
          maxLength={MAX_CHAT_NAME}
          placeholder="ShopBuddy"
          autoComplete="off"
          autoFocus
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={`${id}-customer`} className="text-sm font-medium text-ink">
          What should we call you?
        </label>
        <input
          id={`${id}-customer`}
          value={customerName}
          onChange={(event) => setCustomerName(event.target.value)}
          maxLength={MAX_CHAT_NAME}
          autoComplete="off"
          className={inputClass}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving}
          className="h-9 rounded-full bg-gradient-to-br from-gold to-gold-dark px-4 text-sm font-semibold text-onyx transition hover:brightness-105 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save names"}
        </button>
        <button type="button" onClick={onCancel} className="h-9 rounded-full px-3 text-sm text-muted transition-colors hover:text-ink">
          Cancel
        </button>
      </div>
    </form>
  );
}
