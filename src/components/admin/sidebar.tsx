"use client";

import {
  BarChart3,
  Bell,
  BookOpenText,
  ChartPie,
  CircleCheckBig,
  FolderTree,
  Gauge,
  HandCoins,
  Image as ImageIcon,
  Landmark,
  ListTree,
  Mail,
  Menu,
  MessagesSquare,
  NotebookPen,
  Package,
  PackagePlus,
  Percent,
  ReceiptText,
  RotateCcw,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Ticket,
  Truck,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { usePolling } from "@/components/ui/use-polling";
import { cn } from "@/lib/utils";
import type { AdminNavGroup } from "./nav";

const ICONS: Record<string, typeof Gauge> = {
  dashboard: Gauge,
  reports: BarChart3,
  orders: ShoppingCart,
  returns: RotateCcw,
  customers: Users,
  livechat: MessagesSquare,
  messages: Mail,
  accounting: Landmark,
  purchases: PackagePlus,
  invoices: ReceiptText,
  vouchers: NotebookPen,
  parties: HandCoins,
  ledger: BookOpenText,
  statements: ChartPie,
  accounts: ListTree,
  products: Package,
  inventory: Warehouse,
  categories: FolderTree,
  brands: Tag,
  attributes: SlidersHorizontal,
  discounts: Percent,
  coupons: Ticket,
  banners: ImageIcon,
  delivery: Truck,
  settings: Settings,
  staff: ShieldCheck,
  notifications: Bell,
  audit: ScrollText,
  ai: Sparkles,
  approvals: CircleCheckBig,
};

const INBOX = "/admin/inbox";
type InboxPulse = { waiting: number; version: string };

/**
 * Keeps the number of customers waiting in Live chat up to date on every admin page. On the inbox
 * page it looks more often, and reloads the page's data only when a chat has changed.
 */
function useInboxPulse(server: InboxPulse | null, onInbox: boolean) {
  const router = useRouter();
  const [pulse, setPulse] = useState(server);
  const [seen, setSeen] = useState(server);
  if (server !== seen) {
    setSeen(server);
    setPulse(server);
  }
  usePolling(
    async () => {
      const response = await fetch("/api/admin/inbox");
      if (!response.ok || !pulse) return;
      const next = (await response.json()) as InboxPulse;
      if (onInbox && next.version !== pulse.version) router.refresh();
      setPulse(onInbox ? next : { ...pulse, waiting: next.waiting });
    },
    server === null ? null : onInbox ? 5 : 60,
    15,
  );
  return pulse?.waiting ?? 0;
}

/** The menu item for the open page: the longest address it starts with, so a section's first page is not marked on its sub-pages. */
function activeHref(groups: AdminNavGroup[], pathname: string): string | undefined {
  return groups
    .flatMap((group) => group.items.map((item) => item.href))
    .filter((href) => pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

export function AdminSidebar({ groups, storeName, inbox }: { groups: AdminNavGroup[]; storeName: string; inbox: InboxPulse | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const current = activeHref(groups, pathname);
  const waiting = useInboxPulse(inbox, pathname.startsWith(INBOX));

  const nav = (
    <nav aria-label="Admin" className="space-y-6 px-3 py-4" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
      {groups.map((group) => (
        <div key={group.label}>
          <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-ivory/40">{group.label}</p>
          <ul className="mt-2 space-y-0.5">
            {group.items.map((item) => {
              const Icon = ICONS[item.icon] ?? Gauge;
              const active = item.href === current;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                      active ? "bg-gold text-ink" : "text-ivory/75 hover:bg-white/5 hover:text-ivory",
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {item.label}
                    {item.href === INBOX && waiting > 0 ? (
                      <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-[#dc2626] px-1.5 text-[11px] font-bold leading-none text-white">
                        {waiting}
                        <span className="sr-only"> waiting</span>
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <>
      <div className="flex h-14 items-center justify-between bg-ink px-4 text-ivory lg:hidden">
        <Link href="/admin" className="font-display text-lg font-semibold text-gold">
          {storeName} Admin
        </Link>
        <button type="button" onClick={() => setOpen(true)} className="grid h-10 w-10 place-items-center rounded-md hover:bg-white/10" aria-label="Open admin menu">
          <Menu className="h-5 w-5" />
        </button>
      </div>
      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Admin menu">
          <button type="button" className="absolute inset-0 bg-ink/60" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-ink">
            <div className="flex h-14 items-center justify-between px-4">
              <span className="font-display text-lg text-gold">{storeName}</span>
              <button type="button" onClick={() => setOpen(false)} className="grid h-10 w-10 place-items-center rounded-md text-ivory hover:bg-white/10" aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
          </div>
        </div>
      ) : null}
      <aside className="fixed inset-y-0 left-0 hidden w-64 overflow-y-auto bg-ink lg:block">
        <div className="flex h-16 items-center gap-2 border-b border-white/10 px-6">
          <span className="grid h-9 w-9 place-items-center rounded-full border border-gold text-[11px] font-bold text-gold">AKR</span>
          <span className="font-display text-lg font-semibold text-ivory">Admin</span>
        </div>
        {nav}
      </aside>
    </>
  );
}
