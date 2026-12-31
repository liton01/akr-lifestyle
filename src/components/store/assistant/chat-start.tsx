"use client";

import { ArrowLeft, Loader2, MessageCircleMore, Minus } from "lucide-react";
import Image from "next/image";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { ChatContact } from "@/lib/live-chat";
import { cn } from "@/lib/utils";
import { LogoEmblem } from "../logo";

/**
 * What a customer sees before their first Live Chat: a welcome screen, then a short form asking for
 * their name and phone number so the team knows who they are talking to and can call back.
 */

export type StoreBrand = { name: string; logoUrl: string | null };

const REPLY_NOTE = "We reply right here in this chat";

/** Black and gold in both themes, like the site header. */
const welcomeBackground = "bg-onyx bg-[radial-gradient(circle_at_108%_-12%,rgb(198_166_107/0.42)_0_46%,transparent_46.4%),linear-gradient(160deg,#171717_30%,#5a4726_78%,#a88a50)] text-pearl";
const headerBackground = "bg-onyx bg-[radial-gradient(circle_at_112%_-30%,rgb(198_166_107/0.36)_0_46%,transparent_46.6%),linear-gradient(160deg,#171717_40%,#4a3b21)] text-pearl";
const iconButtonClass = "grid h-9 w-9 shrink-0 place-items-center rounded-full text-pearl/80 transition-colors hover:bg-pearl/10 hover:text-pearl";

function BrandMark({ brand, className }: { brand: StoreBrand; className?: string }) {
  const gradientId = `chat-logo-${useId()}`;
  if (brand.logoUrl) return <Image src={brand.logoUrl} alt="" width={160} height={64} className={cn("w-auto max-w-40 object-contain", className)} />;
  return <LogoEmblem gradientId={gradientId} className={cn("aspect-square", className)} />;
}

function MinimiseButton({ onClose, className }: { onClose: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClose} aria-label="Minimise chat" className={cn(iconButtonClass, className)}>
      <Minus className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

export function ChatWelcome({ brand, onStart, onClose }: { brand: StoreBrand; onStart: () => void; onClose: () => void }) {
  return (
    <div className={cn("flex h-full flex-col overflow-y-auto p-5", welcomeBackground)}>
      <h2 id="shopbuddy-title" className="sr-only">
        Live Chat
      </h2>
      <div className="flex items-start justify-between">
        <BrandMark brand={brand} className="h-14" />
        <MinimiseButton onClose={onClose} />
      </div>
      <div className="assistant-message-in mt-6 flex flex-1 flex-col rounded-3xl border border-pearl/20 bg-pearl/[0.07] p-5 backdrop-blur-sm">
        <div lang="bn" className="my-auto py-4">
          <p className="text-[25px] font-bold leading-[1.45]">
            আসসালামু আলাইকুম,
            <br />
            {brand.name}-এ স্বাগতম।
          </p>
          <p className="mt-4 text-base leading-7 text-pearl/85">আপনাকে কিভাবে সহযোগিতা করতে পারি?</p>
        </div>
        <button
          type="button"
          onClick={onStart}
          className="flex w-full items-center gap-4 rounded-2xl bg-[#fff] px-5 py-4 text-left text-onyx shadow-[0_16px_32px_-16px_rgb(0_0_0/0.6)] transition hover:-translate-y-0.5 active:translate-y-0"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-gold-light via-gold to-[#a88a50]">
            <MessageCircleMore className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span lang="bn" className="block text-lg font-semibold leading-7">
              মেসেজ করুন।
            </span>
            <span className="block text-[13px] leading-5 text-[#6b6b6b]">{REPLY_NOTE}</span>
          </span>
        </button>
      </div>
    </div>
  );
}

function BangladeshFlag() {
  return (
    <svg viewBox="0 0 20 12" className="h-3.5 w-6 shrink-0 rounded-[2px]" aria-hidden="true">
      <rect width="20" height="12" fill="#006a4e" />
      <circle cx="9" cy="6" r="4" fill="#f42a41" />
    </svg>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}{" "}
        <span className="text-danger" aria-hidden="true">
          *
        </span>
      </label>
      {children}
    </div>
  );
}

const boxClass =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-white text-[15px] text-ink transition-[border-color,box-shadow] focus-within:border-gold focus-within:shadow-[0_0_0_3px_rgb(198_166_107/0.18)]";
const inputClass = "h-full w-full min-w-0 bg-transparent px-4 outline-none placeholder:text-muted";

/** `prefill` is null while it is still being fetched. `onStart` returns an error message, or null when the chat has started. */
export function ChatContactForm({
  brand,
  prefill,
  onStart,
  onBack,
  onClose,
}: {
  brand: StoreBrand;
  prefill: ChatContact | null;
  onStart: (contact: ChatContact) => Promise<string | null>;
  onBack: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className={cn("relative px-4 pb-6 pt-5 text-center", headerBackground)}>
        <button type="button" onClick={onBack} aria-label="Back" className={cn(iconButtonClass, "absolute left-3 top-3")}>
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <MinimiseButton onClose={onClose} className="absolute right-3 top-3" />
        <h2 id="shopbuddy-title" className="sr-only">
          Live Chat
        </h2>
        <BrandMark brand={brand} className="mx-auto h-14" />
        <p className="mt-2 font-semibold">{brand.name}</p>
        <p className="mt-0.5 text-[13px] text-pearl/90">{REPLY_NOTE}</p>
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain bg-ivory/40 p-3 [scrollbar-width:thin]">
        {prefill ? (
          <ContactFields prefill={prefill} onStart={onStart} />
        ) : (
          <div className="grid place-items-center py-16 text-gold-deep">
            <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading your chat" />
          </div>
        )}
      </div>
    </div>
  );
}

function ContactFields({ prefill, onStart }: { prefill: ChatContact; onStart: (contact: ChatContact) => Promise<string | null> }) {
  const id = useId();
  const [name, setName] = useState(prefill.name);
  // The country code is shown in front of the box, so the number's own leading 0 is left out.
  const [phone, setPhone] = useState(prefill.phone.replace(/^0/, ""));
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStarting(true);
    setError(await onStart({ name, phone }));
    setStarting(false);
  }

  return (
    <form onSubmit={handleSubmit} className="assistant-message-in space-y-5 rounded-2xl bg-white px-5 py-6 shadow-[var(--shadow-card)]">
      <p lang="bn" className="text-center text-[17px] leading-8 text-ink">
        কাস্টমার কেয়ার প্রতিনিধির সাথে কথা বলতে নিচের তথ্যগুলো শেয়ার করুন।
      </p>
      <Field id={`${id}-name`} label="Full Name">
        <div className={boxClass}>
          <input
            id={`${id}-name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            minLength={2}
            maxLength={100}
            autoComplete="name"
            autoFocus
            placeholder="Enter your name"
            className={inputClass}
          />
        </div>
      </Field>
      <Field id={`${id}-phone`} label="Phone Number">
        <div className={cn(boxClass, "flex overflow-hidden")}>
          <span className="flex shrink-0 items-center gap-2 border-r border-line bg-ivory px-3 text-ink">
            <BangladeshFlag />
            +880
          </span>
          <input
            id={`${id}-phone`}
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            required
            maxLength={20}
            autoComplete="tel"
            placeholder="Your phone number"
            className={inputClass}
          />
        </div>
      </Field>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={starting}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-gold bg-gold/15 font-semibold text-gold-deep transition-colors hover:bg-gold hover:text-onyx disabled:opacity-60"
      >
        {starting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Start Chat
      </button>
    </form>
  );
}
