import "server-only";
import { toMinor, type DecimalLike } from "@/lib/money";
import type { PeriodInfo } from "@/lib/ai/types";
import { maskEmail, maskPhone } from "@/lib/utils";
import { addDays, formatZonedDateInput, parseZonedDate, startOfMonthInZone, startOfTodayInZone, startOfZonedDay, zonedParts } from "@/server/services/dates";

/** Formatting and period helpers shared by AKR AI tools. */

export const taka = (minor: number) => Math.round(minor) / 100;
export const decimalTaka = (value: DecimalLike | null | undefined) => (value === null || value === undefined ? 0 : taka(toMinor(value)));

export function dateTimeLabel(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(date);
}

export function dateLabel(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", year: "numeric" }).format(date);
}

/**
 * Text written by customers or staff (names, notes, reasons) is untrusted when it reaches the
 * model: control characters are removed and length is capped.
 */
export function untrusted(text: string | null | undefined, max = 300): string | null {
  if (text === null || text === undefined) return null;
  const clean = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function contactPhone(phone: string, mask: boolean) {
  return mask ? maskPhone(phone) : phone;
}

export function contactEmail(email: string | null, mask: boolean) {
  return email ? (mask ? maskEmail(email) : email) : null;
}

// ─── Periods ─────────────────────────────────────────────────────────────────

export const PERIOD_KEYS = ["today", "yesterday", "last7Days", "last30Days", "thisMonth", "lastMonth", "last90Days", "thisYear", "all"] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

const PERIOD_LABELS: Record<PeriodKey, string> = {
  today: "Today",
  yesterday: "Yesterday",
  last7Days: "Last 7 days",
  last30Days: "Last 30 days",
  thisMonth: "This month",
  lastMonth: "Last month",
  last90Days: "Last 90 days",
  thisYear: "This year",
  all: "All time",
};

export type ResolvedPeriod = { key: string; label: string; from: Date; to: Date };

/**
 * Resolve a named period (or a custom YYYY-MM-DD range, inclusive, at most 366 days) in the store
 * time zone. `to` is exclusive, matching the existing reports.
 */
export function resolveAiPeriod(input: { period?: PeriodKey; from?: string; to?: string }, timeZone: string, now = new Date()): ResolvedPeriod {
  const today = startOfTodayInZone(now, timeZone);
  const tomorrow = addDays(today, 1);
  const customFrom = parseZonedDate(input.from, timeZone);
  const customTo = parseZonedDate(input.to, timeZone);
  if (customFrom && customTo && customTo >= customFrom && addDays(customTo, 1).getTime() - customFrom.getTime() <= 366 * 86_400_000) {
    return { key: "custom", label: `${input.from} to ${input.to}`, from: customFrom, to: addDays(customTo, 1) };
  }
  const key = input.period ?? "last30Days";
  const p = zonedParts(now, timeZone);
  switch (key) {
    case "today":
      return { key, label: PERIOD_LABELS[key], from: today, to: tomorrow };
    case "yesterday":
      return { key, label: PERIOD_LABELS[key], from: addDays(today, -1), to: today };
    case "last7Days":
      return { key, label: PERIOD_LABELS[key], from: addDays(today, -6), to: tomorrow };
    case "thisMonth":
      return { key, label: PERIOD_LABELS[key], from: startOfMonthInZone(now, timeZone), to: tomorrow };
    case "lastMonth": {
      const thisMonth = startOfMonthInZone(now, timeZone);
      const prev = p.month === 1 ? startOfZonedDay(p.year - 1, 12, 1, timeZone) : startOfZonedDay(p.year, p.month - 1, 1, timeZone);
      return { key, label: PERIOD_LABELS[key], from: prev, to: thisMonth };
    }
    case "last90Days":
      return { key, label: PERIOD_LABELS[key], from: addDays(today, -89), to: tomorrow };
    case "thisYear":
      return { key, label: PERIOD_LABELS[key], from: startOfZonedDay(p.year, 1, 1, timeZone), to: tomorrow };
    case "all":
      return { key, label: PERIOD_LABELS[key], from: new Date(Date.UTC(2000, 0, 1)), to: tomorrow };
    default:
      return { key: "last30Days", label: PERIOD_LABELS.last30Days, from: addDays(today, -29), to: tomorrow };
  }
}

/** The period of the same length immediately before `period` (or the previous calendar month). */
export function previousPeriod(period: ResolvedPeriod, timeZone: string): ResolvedPeriod {
  if (period.key === "thisMonth" || period.key === "lastMonth") {
    const p = zonedParts(addDays(period.from, -1), timeZone);
    const from = startOfZonedDay(p.year, p.month, 1, timeZone);
    // Same number of days into the month, so a partial "this month" is compared fairly.
    const days = Math.round((period.to.getTime() - period.from.getTime()) / 86_400_000);
    const to = period.key === "lastMonth" ? period.from : addDays(from, days);
    return { key: "previous", label: period.key === "lastMonth" ? "The month before" : "Same days last month", from, to: to > period.from ? period.from : to };
  }
  const length = period.to.getTime() - period.from.getTime();
  return { key: "previous", label: "Previous period", from: new Date(period.from.getTime() - length), to: period.from };
}

export function periodInfo(period: ResolvedPeriod, timeZone: string): PeriodInfo {
  return {
    key: period.key,
    label: period.label,
    from: formatZonedDateInput(period.from, timeZone),
    to: formatZonedDateInput(addDays(period.to, -1), timeZone),
  };
}
