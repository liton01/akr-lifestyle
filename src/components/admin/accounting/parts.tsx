import type { PostingStatus } from "@prisma/client";
import Link from "next/link";
import type { ReactNode } from "react";
import { Alert, Badge } from "@/components/ui/feedback";
import { formatBDT } from "@/lib/money";
import { cn } from "@/lib/utils";

/** Small pieces shared by the accounting pages. */

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

/** Accounting dates are calendar days stored at UTC midnight, so they are always shown in UTC. */
export const formatDay = (date: Date) => dayFormat.format(date);

/** The same day for a date input. */
export const dayInput = (date: Date) => date.toISOString().slice(0, 10);

export const textLink = "font-medium underline decoration-gold decoration-2 underline-offset-4 hover:text-gold-deep";

/** An amount in a table: zero is a quiet dash, below zero is red. */
export function Amount({ value, className }: { value: number; className?: string }) {
  if (value === 0) return <span className={cn("text-muted", className)}>–</span>;
  return <span className={cn(value < 0 && "text-danger", className)}>{formatBDT(value)}</span>;
}

/** Payment state of a purchase or invoice. */
export function DueBadge({ status, due, paid, returned }: { status: PostingStatus; due: number; paid: number; returned?: number }) {
  if (status === "VOID") return <Badge tone="neutral">Void</Badge>;
  if (due < 0) return <Badge tone="info">Money to come back</Badge>;
  if (due === 0) return returned && !paid ? <Badge tone="neutral">Returned</Badge> : <Badge tone="success">Paid</Badge>;
  return paid > 0 ? <Badge tone="warning">Partly paid</Badge> : <Badge tone="danger">Due</Badge>;
}

export function StatusBadge({ status }: { status: PostingStatus }) {
  return status === "VOID" ? <Badge tone="neutral">Void</Badge> : <Badge tone="success">Posted</Badge>;
}

/** Messages every accounting page can show at its top. */
export function AccountingNotices({ upToDate, saved, printHref }: { upToDate: boolean; saved?: string | null; printHref?: string }) {
  return (
    <>
      {saved ? (
        <Alert tone="success" className="mb-4">
          {saved} saved.
          {printHref ? (
            <>
              {" "}
              <Link href={printHref} target="_blank" className={textLink}>
                Print it
              </Link>
            </>
          ) : null}
        </Alert>
      ) : null}
      {upToDate ? null : (
        <Alert tone="warning" className="mb-4" title="The latest website orders are not in the books yet">
          Something went wrong while adding them. The amounts below may be incomplete; open the page again in a minute.
        </Alert>
      )}
    </>
  );
}

/** Row of links that switch between views of one page. */
export function Tabs({ items, label }: { items: { href: string; label: string; active: boolean }[]; label: string }) {
  return (
    <nav aria-label={label} className="mb-4 flex flex-wrap gap-1 rounded-xl border border-line bg-white p-2 shadow-sm">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn("rounded-md px-4 py-2 text-sm font-medium", item.active ? "bg-ink text-ivory" : "text-charcoal hover:bg-ivory")}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/** A line of totals under a list. */
export function ListTotals({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 px-1 text-sm text-muted">
      {items.map((item) => (
        <span key={item.label}>
          {item.label}: <strong className="tabular-nums text-ink">{item.value}</strong>
        </span>
      ))}
    </p>
  );
}
