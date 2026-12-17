import type { ReactNode } from "react";

/**
 * Shared pieces of the header's action buttons (track order, account, cart), used by both the
 * server header and the client account menu. On phones only the icon shows; from `lg` the icon
 * sits in a bordered circle with a two-line label beside it. Put `group` on the parent link.
 */
export function HeaderActionIcon({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <span className={`relative grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors lg:border ${dark ? "border-ivory/20 bg-ink text-ivory group-hover:bg-ink lg:group-hover:border-gold" : "border-line bg-white text-ink group-hover:bg-ivory lg:group-hover:border-gold"}`}>
      {children}
    </span>
  );
}

/**
 * Header action shown as an icon with a short label underneath (the label appears from `lg`).
 * `count` adds a gold badge, shown even at zero so the cart total is always visible.
 * Put `group` on the parent link or button.
 */
export function HeaderStackItem({ icon, label, count }: { icon: ReactNode; label: ReactNode; count?: number }) {
  return (
    <span className="flex flex-col items-center gap-1 px-1 text-ink transition-colors group-hover:text-gold-deep lg:px-2">
      <span className="relative grid h-10 w-10 place-items-center lg:h-7 lg:w-7">
        {icon}
        {count !== undefined ? (
          <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-gradient-to-br from-gold to-gold-dark px-1 text-[10px] font-bold leading-none text-onyx ring-2 ring-white lg:-right-2 lg:-top-1.5">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </span>
      <span className="hidden max-w-24 truncate whitespace-nowrap text-xs font-medium text-charcoal transition-colors group-hover:text-gold-deep lg:block">{label}</span>
    </span>
  );
}

export function HeaderActionText({ top, bottom, dark = false }: { top: ReactNode; bottom: ReactNode; dark?: boolean }) {
  return (
    <span className="hidden flex-col whitespace-nowrap text-left leading-tight lg:flex">
      <span className={`max-w-32 truncate text-[11px] ${dark ? "text-ivory/55" : "text-muted"}`}>{top}</span>
      <span className={`text-[13px] font-semibold transition-colors ${dark ? "text-ivory group-hover:text-gold" : "text-ink group-hover:text-gold-deep"}`}>{bottom}</span>
    </span>
  );
}
