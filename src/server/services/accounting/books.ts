import { randomUUID } from "node:crypto";
import { Prisma, type PartyType, type VoucherType } from "@prisma/client";
import { DEFAULT_ACCOUNTS, documentNumber, type NumberSeries, type SystemAccount } from "@/lib/accounting";
import { ConflictError, ValidationError } from "@/lib/errors";
import { fromMinor, toMinor } from "@/lib/money";
import type { Db, Tx } from "@/server/db";
import { formatZonedDateInput } from "@/server/services/dates";

/**
 * The books: double-entry bookkeeping shared by every accounting feature.
 *
 * • Everything that changes a balance is a voucher whose debits equal its credits. `postVouchers`
 *   is the only function that writes vouchers, and it refuses anything else.
 * • Vouchers are never edited or deleted. A mistake is voided (kept, but counted nowhere) and re-entered.
 * • Amounts are integer poisha here, as in the rest of the store.
 */

export type PostingLine = {
  account: SystemAccount | { id: string };
  /** Poisha. Give one of the two; lines with neither are left out. */
  debit?: number;
  credit?: number;
  partyId?: string | null;
  /** The bill or invoice this line pays. */
  purchaseId?: string | null;
  salesInvoiceId?: string | null;
  memo?: string | null;
};

export type Posting = {
  type: VoucherType;
  /** Number to use; otherwise the next one of `series` (by default the voucher type's own series). */
  number?: string;
  series?: NumberSeries;
  date: Date;
  /** The amount shown for the voucher, in poisha. Defaults to the total of its debits. */
  amount?: number;
  narration?: string | null;
  reference?: string | null;
  partyId?: string | null;
  sourceKey?: string | null;
  orderId?: string | null;
  purchaseId?: string | null;
  salesInvoiceId?: string | null;
  createdById?: string | null;
  lines: PostingLine[];
};

// ─────────────────────────────────────────────────────────────────────────────
// Dates
// ─────────────────────────────────────────────────────────────────────────────

/** Accounting dates are calendar days, stored as that day at UTC midnight. */
export function accountingDay(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}

/** The accounting day on which something happened, in the store time zone. */
export function accountingDayOf(instant: Date, timeZone: string): Date {
  return accountingDay(formatZonedDateInput(instant, timeZone));
}

// ─────────────────────────────────────────────────────────────────────────────
// Accounts and numbers
// ─────────────────────────────────────────────────────────────────────────────

const SYSTEM_KEYS = DEFAULT_ACCOUNTS.flatMap((a) => (a.systemKey ? [a.systemKey] : []));

/** Ids of the accounts the store posts to. Creates the chart of accounts the first time. */
export async function systemAccounts(db: Db): Promise<Record<SystemAccount, string>> {
  const load = async () => {
    const rows = await db.ledgerAccount.findMany({ where: { systemKey: { in: SYSTEM_KEYS } }, select: { id: true, systemKey: true } });
    return Object.fromEntries(rows.map((r) => [r.systemKey, r.id])) as Partial<Record<SystemAccount, string>>;
  };
  let accounts = await load();
  if (SYSTEM_KEYS.some((key) => !accounts[key])) {
    await db.ledgerAccount.createMany({ data: DEFAULT_ACCOUNTS.map((a) => ({ ...a })), skipDuplicates: true });
    accounts = await load();
    const missing = SYSTEM_KEYS.filter((key) => !accounts[key]);
    if (missing.length) throw new ConflictError(`The chart of accounts is incomplete (${missing.join(", ")}).`);
  }
  return accounts as Record<SystemAccount, string>;
}

/** Take the next `count` numbers of a series. The row lock makes them unique and without gaps. */
async function takeNumbers(tx: Tx, series: NumberSeries, count: number): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "DocumentSequence" ("key", "value") VALUES (${series}, ${count})
    ON CONFLICT ("key") DO UPDATE SET "value" = "DocumentSequence"."value" + ${count}
    RETURNING "value"`;
  return Number(rows[0]!.value) - count + 1;
}

export async function nextNumber(tx: Tx, series: NumberSeries): Promise<string> {
  return documentNumber(series, await takeNumbers(tx, series, 1));
}

// ─────────────────────────────────────────────────────────────────────────────
// Posting
// ─────────────────────────────────────────────────────────────────────────────

function checkedLines(posting: Posting) {
  const lines = posting.lines
    .map((line) => ({ ...line, debit: line.debit ?? 0, credit: line.credit ?? 0 }))
    .filter((line) => line.debit !== 0 || line.credit !== 0);
  let debit = 0;
  let credit = 0;
  for (const line of lines) {
    if (line.debit < 0 || line.credit < 0 || (line.debit > 0 && line.credit > 0)) throw new ValidationError("Each line needs either a debit or a credit.");
    debit += line.debit;
    credit += line.credit;
  }
  if (lines.length < 2 || debit !== credit) {
    throw new ValidationError(`Debits (৳${fromMinor(debit)}) and credits (৳${fromMinor(credit)}) must be equal.`);
  }
  return { lines, total: debit };
}

/** Save balanced vouchers, in the order given. Must run inside the transaction of the event it records. */
export async function postVouchers(tx: Tx, postings: Posting[]): Promise<{ id: string; number: string }[]> {
  if (postings.length === 0) return [];
  const accounts = await systemAccounts(tx);

  const perSeries = new Map<NumberSeries, number>();
  for (const p of postings) if (!p.number) perSeries.set(p.series ?? p.type, (perSeries.get(p.series ?? p.type) ?? 0) + 1);
  const next = new Map<NumberSeries, number>();
  // Always in the same order, so two postings at once cannot wait for each other.
  for (const [series, count] of [...perSeries].sort(([a], [b]) => a.localeCompare(b))) next.set(series, await takeNumbers(tx, series, count));
  const numberFor = (p: Posting) => {
    if (p.number) return p.number;
    const series = p.series ?? p.type;
    const value = next.get(series)!;
    next.set(series, value + 1);
    return documentNumber(series, value);
  };

  const vouchers: Prisma.VoucherCreateManyInput[] = [];
  const voucherLines: Prisma.VoucherLineCreateManyInput[] = [];
  for (const posting of postings) {
    const { lines, total } = checkedLines(posting);
    const id = randomUUID();
    vouchers.push({
      id,
      number: numberFor(posting),
      type: posting.type,
      date: posting.date,
      amount: fromMinor(posting.amount ?? total),
      narration: posting.narration ?? null,
      reference: posting.reference ?? null,
      partyId: posting.partyId ?? null,
      sourceKey: posting.sourceKey ?? null,
      orderId: posting.orderId ?? null,
      purchaseId: posting.purchaseId ?? null,
      salesInvoiceId: posting.salesInvoiceId ?? null,
      createdById: posting.createdById ?? null,
    });
    lines.forEach((line, sortOrder) =>
      voucherLines.push({
        voucherId: id,
        accountId: typeof line.account === "string" ? accounts[line.account] : line.account.id,
        partyId: line.partyId ?? null,
        purchaseId: line.purchaseId ?? null,
        salesInvoiceId: line.salesInvoiceId ?? null,
        debit: fromMinor(line.debit),
        credit: fromMinor(line.credit),
        memo: line.memo ?? null,
        sortOrder,
      }),
    );
  }
  await tx.voucher.createMany({ data: vouchers });
  await tx.voucherLine.createMany({ data: voucherLines });
  await refreshPaidAmounts(tx, voucherLines);
  return vouchers.map((v) => ({ id: v.id!, number: v.number }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Dues
// ─────────────────────────────────────────────────────────────────────────────

/** Recalculate what has been paid on the bills and invoices these lines settle. */
export async function refreshPaidAmounts(tx: Tx, lines: { purchaseId?: string | null; salesInvoiceId?: string | null }[]) {
  const purchaseIds = [...new Set(lines.flatMap((l) => (l.purchaseId ? [l.purchaseId] : [])))];
  const invoiceIds = [...new Set(lines.flatMap((l) => (l.salesInvoiceId ? [l.salesInvoiceId] : [])))];
  if (purchaseIds.length) {
    await tx.$executeRaw`
      UPDATE "Purchase" d SET "updatedAt" = now(), "paidAmount" = COALESCE((
        SELECT SUM(l."debit" - l."credit") FROM "VoucherLine" l JOIN "Voucher" v ON v."id" = l."voucherId"
        WHERE l."purchaseId" = d."id" AND v."status" = 'POSTED'), 0)
      WHERE d."id" IN (${Prisma.join(purchaseIds)})`;
  }
  if (invoiceIds.length) {
    await tx.$executeRaw`
      UPDATE "SalesInvoice" d SET "updatedAt" = now(), "paidAmount" = COALESCE((
        SELECT SUM(l."credit" - l."debit") FROM "VoucherLine" l JOIN "Voucher" v ON v."id" = l."voucherId"
        WHERE l."salesInvoiceId" = d."id" AND v."status" = 'POSTED'), 0)
      WHERE d."id" IN (${Prisma.join(invoiceIds)})`;
  }
}

/**
 * Split money paid to a supplier, or received from a customer, over their unpaid bills, oldest first.
 * Whatever is left over stays on their account without a bill (an advance, or an opening balance).
 */
export async function settleOldestFirst(tx: Tx, partyType: PartyType, partyId: string, amount: number): Promise<PostingLine[]> {
  const supplier = partyType === "SUPPLIER";
  const table = supplier ? Prisma.sql`"Purchase"` : Prisma.sql`"SalesInvoice"`;
  const open = await tx.$queryRaw<{ id: string; due: Prisma.Decimal }[]>`
    SELECT "id", "total" - "returnedAmount" - "paidAmount" AS "due"
    FROM ${table}
    WHERE "partyId" = ${partyId} AND "status" = 'POSTED' AND "total" - "returnedAmount" - "paidAmount" > 0
    ORDER BY "date", "createdAt", "id"
    FOR UPDATE`;
  const side = (value: number) => (supplier ? { account: "PAYABLE" as const, debit: value } : { account: "RECEIVABLE" as const, credit: value });
  const lines: PostingLine[] = [];
  let left = amount;
  for (const doc of open) {
    if (left <= 0) break;
    const part = Math.min(left, toMinor(doc.due));
    lines.push({ ...side(part), partyId, ...(supplier ? { purchaseId: doc.id } : { salesInvoiceId: doc.id }) });
    left -= part;
  }
  if (left > 0) lines.push({ ...side(left), partyId });
  return lines;
}

/** A cash, bank or mobile account that money can move through. */
export async function requireMoneyAccount(db: Db, id: string, field = "moneyAccountId") {
  const account = await db.ledgerAccount.findUnique({ where: { id } });
  if (!account || !account.isMoney || !account.isActive) {
    throw new ValidationError("Choose a cash, bank or mobile account.", { [field]: ["Choose an account."] });
  }
  return account;
}
