"use client";

import { Loader2, MessageCircleMore, MessagesSquare, Phone, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { WhatsappIcon } from "./social-icons";

// The chat (and the AI SDK) loads only when the customer first opens ShopBuddy.
const AssistantPanel = dynamic(() => import("./assistant/assistant-panel").then((m) => m.AssistantPanel), {
  ssr: false,
  loading: () => (
    <div className="grid h-full place-items-center text-gold-deep">
      <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading ShopBuddy" />
    </div>
  ),
});

/** Sign-in pages, where a visitor's ShopBuddy option would only point back at the page itself. */
const AUTH_PAGES = ["/login", "/register", "/forgot-password", "/reset-password"];

const optionClass = "group flex items-center gap-3 rounded-full";

/** What every option looks like: a text label with a round coloured icon to its right. */
function OptionFace({ label, circleClass, children }: { label: string; circleClass: string; children: ReactNode }) {
  return (
    <>
      <span className="whitespace-nowrap rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-medium text-ink shadow-[0_8px_20px_-8px_rgb(23_23_23/0.35)] transition-colors group-hover:text-gold-deep">
        {label}
      </span>
      <span
        className={cn(
          "grid h-12 w-12 place-items-center rounded-full shadow-[0_10px_24px_-8px_rgb(23_23_23/0.5)] transition-transform duration-200 group-hover:scale-105",
          circleClass,
        )}
      >
        {children}
      </span>
    </>
  );
}

/**
 * The floating contact button, bottom-right on every store page. It opens a short menu: Call,
 * WhatsApp and Ask ShopBuddy. The numbers come from Admin → Settings, and an option without a
 * number is left out. ShopBuddy chats with signed-in customers only, so for visitors that option
 * opens the sign-in page, which brings them back afterwards. The chat panel stays mounted once
 * opened, so the conversation survives closing it and moving between pages.
 */
export function ContactLauncher({
  phone,
  whatsappNumber,
  assistantEnabled,
  firstName,
}: {
  phone: string;
  whatsappNumber: string;
  assistantEnabled: boolean;
  /** The signed-in customer's first name, or null for a visitor. */
  firstName: string | null;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatLoaded, setChatLoaded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // A click or tap anywhere else closes the menu.
  useEffect(() => {
    if (!menuOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [menuOpen]);

  const tel = phone.replace(/[^\d+]/g, "");
  const whatsapp = whatsappNumber.replace(/\D/g, "");
  const signedIn = firstName !== null;
  const onAuthPage = AUTH_PAGES.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const showAssistant = assistantEnabled && (signedIn || !onAuthPage);
  if (!tel && !whatsapp && !showAssistant) return null;

  const closeMenu = () => setMenuOpen(false);

  function openChat() {
    setMenuOpen(false);
    setChatLoaded(true);
    setChatOpen(true);
  }

  function closeChat() {
    setChatOpen(false);
    buttonRef.current?.focus();
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && menuOpen) {
      event.stopPropagation();
      closeMenu();
      buttonRef.current?.focus();
    }
  }

  function handleChatKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeChat();
    }
  }

  const shopBuddyFace = (
    <OptionFace label="Ask ShopBuddy" circleClass="bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx">
      <MessageCircleMore className="h-6 w-6" strokeWidth={1.9} aria-hidden="true" />
    </OptionFace>
  );
  const options = [
    tel ? (
      <a key="call" href={`tel:${tel}`} onClick={closeMenu} title={phone} className={optionClass}>
        <OptionFace label="Call" circleClass="bg-[#3b82f6] text-[#fff]">
          <Phone className="h-5 w-5 fill-current" strokeWidth={1.5} aria-hidden="true" />
        </OptionFace>
      </a>
    ) : null,
    whatsapp ? (
      <a
        key="whatsapp"
        href={`https://wa.me/${whatsapp}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={closeMenu}
        title={whatsappNumber}
        className={optionClass}
      >
        <OptionFace label="WhatsApp" circleClass="bg-[#25d366] text-[#fff]">
          <WhatsappIcon className="h-6 w-6" />
        </OptionFace>
      </a>
    ) : null,
    showAssistant ? (
      signedIn ? (
        <button key="shopbuddy" type="button" onClick={openChat} className={optionClass}>
          {shopBuddyFace}
        </button>
      ) : (
        <Link
          key="shopbuddy"
          href={`/login?next=${encodeURIComponent(pathname || "/")}`}
          onClick={closeMenu}
          title="Sign in to chat with ShopBuddy"
          className={optionClass}
        >
          {shopBuddyFace}
        </Link>
      )
    ) : null,
  ].filter((option) => option !== null);

  const open = menuOpen || chatOpen;
  return (
    <>
      {chatLoaded && signedIn && (
        <div
          id="shopbuddy-panel"
          role="dialog"
          aria-labelledby="shopbuddy-title"
          hidden={!chatOpen}
          onKeyDown={handleChatKeyDown}
          className={cn(
            "assistant-panel-in fixed inset-x-3 bottom-[5.25rem] z-40 flex h-[min(40rem,calc(100dvh-6.5rem))] flex-col overflow-hidden rounded-3xl border border-line bg-white shadow-[0_24px_64px_-16px_rgb(23_23_23/0.35)]",
            "sm:inset-x-auto sm:bottom-24 sm:right-6 sm:w-[25rem]",
          )}
        >
          <AssistantPanel open={chatOpen} firstName={firstName} onClose={closeChat} />
        </div>
      )}

      <div ref={rootRef} onKeyDown={handleMenuKeyDown} className="fixed bottom-4 right-4 z-40 sm:bottom-6 sm:right-6">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => (chatOpen ? closeChat() : setMenuOpen((value) => !value))}
          aria-expanded={open}
          aria-controls={menuOpen ? "contact-menu" : chatOpen ? "shopbuddy-panel" : undefined}
          aria-label={chatOpen ? "Close ShopBuddy" : "Contact options"}
          className="grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx shadow-[0_12px_32px_-10px_rgb(125_101_53/0.9)] ring-1 ring-onyx/10 transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-10px_rgb(125_101_53/1)] active:translate-y-0"
        >
          {open ? (
            <X className="h-6 w-6" aria-hidden="true" />
          ) : (
            <span className="relative grid h-7 w-7 place-items-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-onyx/10 motion-reduce:hidden [animation-duration:2.4s]" aria-hidden="true" />
              {/* Two speech bubbles read as "chat" at a glance. */}
              <MessagesSquare className="relative h-6 w-6" strokeWidth={1.9} aria-hidden="true" />
            </span>
          )}
        </button>

        {/* After the button in the page order, so Tab moves from the button into the options. */}
        {menuOpen && (
          <ul id="contact-menu" aria-label="Contact options" className="absolute bottom-full right-0 mb-4 flex flex-col items-end gap-3.5">
            {options.map((option, index) => (
              // The options rise one after another, the nearest to the button first.
              <li key={option.key} className="assistant-message-in" style={{ animationDelay: `${(options.length - 1 - index) * 45}ms` }}>
                {option}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
