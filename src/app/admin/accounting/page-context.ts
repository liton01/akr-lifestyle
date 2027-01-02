import "server-only";
import { firstParam } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { accountingDay, systemAccounts } from "@/server/services/accounting/books";
import { syncStoreVouchers } from "@/server/services/accounting/store-sync";
import { formatZonedDateInput } from "@/server/services/dates";
import { resolvePeriod } from "@/server/services/period";

type SearchParams = Record<string, string | string[] | undefined>;

/** Bring the books up to date with the website's orders. False when that failed; what is there can still be read. */
export async function bringUpToDate(timeZone: string): Promise<boolean> {
  await systemAccounts(prisma);
  try {
    await syncStoreVouchers(prisma, timeZone);
    return true;
  } catch (error) {
    console.error("[accounting] Website orders could not be added to the books", error);
    return false;
  }
}

/** Start of every accounting page: check the permission, then bring the books up to date. */
export async function openAccounting(path: string) {
  const user = await requireStaffPage("accounting:manage", path);
  const settings = await getSettings();
  const timeZone = settings.general.timeZone;
  return { user, settings, timeZone, upToDate: await bringUpToDate(timeZone), today: formatZonedDateInput(new Date(), timeZone) };
}

/** The report period from the address, as accounting days. This month unless something else is chosen. */
export function accountingPeriod(params: SearchParams, timeZone: string) {
  const period = resolvePeriod({ range: firstParam(params.range) ?? "month", from: firstParam(params.from), to: firstParam(params.to) }, timeZone);
  return { period, from: accountingDay(period.fromInput), to: accountingDay(period.toInput) };
}

/** Optional from/to dates of a list filter. */
export function dateFilter(params: SearchParams): { from?: Date; to?: Date } {
  const day = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? accountingDay(value) : undefined);
  return { from: day(firstParam(params.from)), to: day(firstParam(params.to)) };
}

/** Number of the document just saved, for the confirmation message at the top of its page. */
export function savedNumber(params: SearchParams): string | null {
  const value = firstParam(params.saved);
  return value && /^[A-Z]{2,3}-\d{5,}$/.test(value) ? value : null;
}
