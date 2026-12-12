"use client";

import { Loader2, Sparkles, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

// The chat (and the AI SDK) loads only when the customer first opens ShopBuddy.
const AssistantPanel = dynamic(() => import("./assistant-panel").then((m) => m.AssistantPanel), {
  ssr: false,
  loading: () => (
    <div className="grid h-full place-items-center text-gold-deep">
      <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading ShopBuddy" />
    </div>
  ),
});

/**
 * ShopBuddy's floating button and chat panel, bottom-right. Rendered only for signed-in
 * customers (see the store layout). The panel stays mounted once opened, so the
 * conversation survives closing it and moving between pages.
 */
export function AssistantLauncher({ firstName }: { firstName: string }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  function toggle() {
    setLoaded(true);
    setOpen((value) => !value);
  }

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  }

  return (
    <>
      {loaded && (
        <div
          id="shopbuddy-panel"
          role="dialog"
          aria-labelledby="shopbuddy-title"
          hidden={!open}
          onKeyDown={handleKeyDown}
          className={cn(
            "assistant-panel-in fixed inset-x-3 bottom-[5.25rem] z-40 flex h-[min(40rem,calc(100dvh-6.5rem))] flex-col overflow-hidden rounded-3xl border border-line bg-white shadow-[0_24px_64px_-16px_rgb(23_23_23/0.35)]",
            "sm:inset-x-auto sm:bottom-24 sm:right-6 sm:w-[25rem]",
          )}
        >
          <AssistantPanel open={open} firstName={firstName} onClose={close} />
        </div>
      )}

      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={loaded ? "shopbuddy-panel" : undefined}
        aria-label={open ? "Close ShopBuddy" : "Chat with ShopBuddy, your AI shopping assistant"}
        className={cn(
          "group fixed bottom-4 right-4 z-40 flex h-14 items-center gap-2 rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx shadow-[0_12px_32px_-10px_rgb(125_101_53/0.9)] ring-1 ring-onyx/10 transition-[transform,box-shadow,padding] duration-300 hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-10px_rgb(125_101_53/1)] active:translate-y-0 sm:bottom-6 sm:right-6",
          open ? "w-14 justify-center" : "pl-4 pr-4 sm:pr-5",
        )}
      >
        {open ? (
          <X className="h-6 w-6" aria-hidden="true" />
        ) : (
          <>
            <span className="relative grid h-7 w-7 place-items-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-onyx/10 motion-reduce:hidden [animation-duration:2.4s]" aria-hidden="true" />
              <Sparkles className="relative h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="hidden text-sm font-semibold sm:inline">Ask ShopBuddy</span>
          </>
        )}
      </button>
    </>
  );
}
