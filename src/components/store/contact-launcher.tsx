"use client";

import { Headset, Loader2, MessageCircleMore, MessagesSquare, Phone, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { usePolling } from "@/components/ui/use-polling";
import type { ChatResponse, ChatState, ChatTarget } from "@/lib/live-chat";
import { cn } from "@/lib/utils";
import { WhatsappIcon } from "./social-icons";

/** How often to look for a reply from the team while the chat box is closed. */
const CHECK_SECONDS = 30;

// The chat (and the AI SDK) loads only when the customer first opens it.
const AssistantPanel = dynamic(() => import("./assistant/assistant-panel").then((m) => m.AssistantPanel), {
  ssr: false,
  loading: () => (
    <div className="grid h-full place-items-center text-gold-deep">
      <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading the chat" />
    </div>
  ),
});

/** Sign-in pages, where a visitor's ShopBuddy option would only point back at the page itself. */
const AUTH_PAGES = ["/login", "/register", "/forgot-password", "/reset-password"];

const optionClass = "group flex items-center gap-3 rounded-full";

/** What every option looks like: a text label with a round coloured icon to its right. */
function OptionFace({ label, circleClass, unread = 0, children }: { label: string; circleClass: string; unread?: number; children: ReactNode }) {
  return (
    <>
      <span className="whitespace-nowrap rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-medium text-ink shadow-[0_8px_20px_-8px_rgb(23_23_23/0.35)] transition-colors group-hover:text-gold-deep">
        {label}
      </span>
      <span
        className={cn(
          "relative grid h-12 w-12 place-items-center rounded-full shadow-[0_10px_24px_-8px_rgb(23_23_23/0.5)] transition-transform duration-200 group-hover:scale-105",
          circleClass,
        )}
      >
        {children}
        <UnreadCount count={unread} />
      </span>
    </>
  );
}

/** The red number on a button when the team has replied and the customer hasn't seen it. */
function UnreadCount({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[#dc2626] px-1 text-[11px] font-bold leading-none text-[#fff] ring-2 ring-white">
      {count > 9 ? "9+" : count}
      <span className="sr-only"> new {count === 1 ? "reply" : "replies"} from our team</span>
    </span>
  );
}

/**
 * The floating contact button, bottom-right on every store page. It opens a short menu: Call,
 * WhatsApp, Ask ShopBuddy (the AI) and Live Chat (the store's staff). The numbers come from
 * Admin → Settings, and an option without a number is left out. ShopBuddy and Live Chat share one
 * chat box. ShopBuddy looks up the customer's orders, so visitors sign in first (and come back
 * afterwards); Live Chat is open to everyone. A red number shows unread replies from the team.
 */
export function ContactLauncher({
  phone,
  whatsappNumber,
  assistantEnabled,
  storeName,
  logoUrl,
  chat: serverChat,
}: {
  phone: string;
  whatsappNumber: string;
  assistantEnabled: boolean;
  storeName: string;
  logoUrl: string | null;
  chat: ChatState;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatLoaded, setChatLoaded] = useState(false);
  const [chat, setChat] = useState(serverChat);
  const [target, setTarget] = useState<ChatTarget>("assistant");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Take over newer data from the server, e.g. after signing in or out (set during render, so no effect is needed).
  const [seenServerChat, setSeenServerChat] = useState(serverChat);
  if (serverChat !== seenServerChat) {
    setSeenServerChat(serverChat);
    setChat(serverChat);
  }

  // The open chat box looks for replies itself.
  usePolling(
    async () => {
      const response = await fetch(`/api/assistant?since=${encodeURIComponent(new Date().toISOString())}`);
      if (response.ok) setChat(((await response.json()) as ChatResponse).state);
    },
    chat.recent && !chatOpen ? CHECK_SECONDS : null,
  );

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
  const onAuthPage = AUTH_PAGES.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const closeMenu = () => setMenuOpen(false);

  function openChat(to: ChatTarget) {
    setMenuOpen(false);
    setTarget(to);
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

  const assistantFace = (
    <OptionFace label={`Ask ${chat.assistantName}`} circleClass="bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx">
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
    !assistantEnabled || (chat.guest && onAuthPage) ? null : chat.guest ? (
      <Link key="assistant" href={`/login?next=${encodeURIComponent(pathname || "/")}`} onClick={closeMenu} title={`Sign in to ask ${chat.assistantName}`} className={optionClass}>
        {assistantFace}
      </Link>
    ) : (
      <button key="assistant" type="button" onClick={() => openChat("assistant")} className={optionClass}>
        {assistantFace}
      </button>
    ),
    <button key="team" type="button" onClick={() => openChat("team")} className={optionClass}>
      <OptionFace label="Live Chat" circleClass="bg-[#171717] text-gold ring-1 ring-gold/40" unread={chat.unread}>
        <Headset className="h-6 w-6" strokeWidth={1.9} aria-hidden="true" />
      </OptionFace>
    </button>,
  ].filter((option) => option !== null);

  const open = menuOpen || chatOpen;
  return (
    <>
      {chatLoaded && (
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
          <AssistantPanel
            // Signing in or out starts with an empty box, so nobody sees the previous person's messages.
            key={chat.guest ? "visitor" : "account"}
            open={chatOpen}
            target={target}
            onTargetChange={setTarget}
            state={chat}
            onState={setChat}
            assistantEnabled={assistantEnabled}
            brand={{ name: storeName, logoUrl }}
            onClose={closeChat}
          />
        </div>
      )}

      <div ref={rootRef} onKeyDown={handleMenuKeyDown} className="fixed bottom-4 right-4 z-40 sm:bottom-6 sm:right-6">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => (chatOpen ? closeChat() : setMenuOpen((value) => !value))}
          aria-expanded={open}
          aria-controls={menuOpen ? "contact-menu" : chatOpen ? "shopbuddy-panel" : undefined}
          aria-label={chatOpen ? "Close chat" : chat.unread > 0 ? `Contact options (${chat.unread} new from our team)` : "Contact options"}
          className="relative grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx shadow-[0_12px_32px_-10px_rgb(125_101_53/0.9)] ring-1 ring-onyx/10 transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-10px_rgb(125_101_53/1)] active:translate-y-0"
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
          {!open && <UnreadCount count={chat.unread} />}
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
