"use client";

import { Activity, CircleCheckBig, History, LayoutDashboard, Lightbulb, MessageSquare, Settings2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/admin/ai", label: "Overview", Icon: LayoutDashboard },
  { href: "/admin/ai/chat", label: "Chat", Icon: MessageSquare },
  { href: "/admin/ai/history", label: "History", Icon: History },
  { href: "/admin/ai/insights", label: "Insights", Icon: Lightbulb },
  { href: "/admin/ai/approvals", label: "Approvals", Icon: CircleCheckBig },
  { href: "/admin/ai/activity", label: "Activity", Icon: Activity },
  { href: "/admin/ai/settings", label: "Settings", Icon: Settings2 },
];

export function AiTabs({ pendingApprovals }: { pendingApprovals: number }) {
  const pathname = usePathname();
  return (
    <nav aria-label="AI dashboard" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
      {TABS.map(({ href, label, Icon }) => {
        const active = href === "/admin/ai" ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors",
              active ? "bg-gold text-onyx" : "text-pearl/75 hover:bg-pearl/10 hover:text-pearl",
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
            {label === "Approvals" && pendingApprovals > 0 ? (
              <span className={cn("grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold", active ? "bg-onyx text-gold" : "bg-gold text-onyx")}>{pendingApprovals}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
