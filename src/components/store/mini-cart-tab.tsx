"use client";

import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Pages that already show the full cart, where the tab would only repeat it. */
const HIDDEN_ON = ["/cart", "/checkout"];

/**
 * Floating cart tab on the right edge of the storefront: item count on top, cart total below.
 * Shown once the cart has something in it; the layout re-renders after "Add to cart", so the
 * numbers stay current and the count bumps each time it changes. Opens the cart page.
 */
export function MiniCartTab({ count, totalLabel }: { count: number; totalLabel: string | null }) {
  const pathname = usePathname();
  if (count <= 0 || HIDDEN_ON.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return null;

  const items = `${count} item${count === 1 ? "" : "s"}`;
  return (
    <Link
      href="/cart"
      aria-label={`View cart: ${items}${totalLabel ? `, ${totalLabel}` : ""}`}
      className="mini-cart-in theme-light group fixed right-0 top-1/2 z-30 hidden w-[4.75rem] -translate-y-1/2 overflow-hidden rounded-l-2xl shadow-[0_18px_40px_-14px_rgb(23_23_23/0.55)] ring-1 ring-onyx/10 transition-[width] duration-300 hover:w-[5.25rem] md:block"
    >
      <span className="flex flex-col items-center gap-1.5 bg-ink px-2 pb-2.5 pt-3 text-ivory">
        <span className="relative grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx shadow-[0_6px_14px_-6px_rgb(198_166_107/0.9)]">
          <ShoppingBag className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
        </span>
        {/* Keyed by the count so the bump replays whenever an item is added or removed. */}
        <span key={count} className="mini-cart-bump text-[13px] font-semibold leading-none">
          {items}
        </span>
      </span>
      <span className="block whitespace-nowrap bg-pearl px-1.5 py-2 text-center text-[12.5px] font-bold leading-none text-gold-deep transition-colors group-hover:bg-gold group-hover:text-onyx">
        {totalLabel ?? "View cart"}
      </span>
    </Link>
  );
}
