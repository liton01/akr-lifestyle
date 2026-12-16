"use client";

import { Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

/** Delete one of your own conversations (the server checks ownership), after a confirmation dialog. */
export function DeleteConversationButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setWorking(true);
    setError(null);
    try {
      const response = await fetch(`/api/ai/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Couldn't delete the conversation.");
        return;
      }
      dialogRef.current?.close();
      router.refresh();
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-2.5 text-xs text-danger hover:border-danger/40 hover:bg-danger/5">
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        Delete
      </button>
      <dialog ref={dialogRef} className="w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-line p-0 shadow-xl backdrop:bg-onyx/50">
        <div className="p-5">
          <h2 className="font-semibold text-ink">Delete this conversation?</h2>
          <p className="mt-1 text-sm text-muted">
            “{title}” and its messages will be deleted. The record of actions AKR AI took is kept for auditing.
          </p>
          {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => dialogRef.current?.close()} className="h-9 rounded-lg border border-line px-4 text-sm hover:bg-ivory">
              Keep it
            </button>
            <button type="button" onClick={remove} disabled={working} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-danger px-4 text-sm font-semibold text-white disabled:opacity-60">
              {working ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              Delete
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
