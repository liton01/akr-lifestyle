import { Prisma, type LedgerAccount, type PostingStatus, type PrismaClient, type VoucherType } from "@prisma/client";
import { partyTypeForAccount } from "@/lib/accounting";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import type { Actor } from "@/lib/permissions";
import { voidSchema, voucherSchema } from "@/lib/validation/accounting";
import { writeAudit } from "@/server/audit";
import { withTransaction, type Db, type Tx } from "@/server/db";
import { assertPermission } from "@/server/services/authz";
import { postVouchers, refreshPaidAmounts, requireMoneyAccount, settleOldestFirst, type Posting, type PostingLine } from "./books";

/** Sources that may be entered again after being voided, so a void one gives up its key. */
export const OPENING_KEY = "opening-balances";

type EnteredLine = { accountId: string; partyId: string | null; memo: string | null; debit: number; credit: number };

/** Check the accounts and parties on a voucher's lines, and split payments of dues over the unpaid bills. */
async function resolveLines(tx: Tx, lines: EnteredLine[]): Promise<PostingLine[]> {
  const accounts = new Map<string, LedgerAccount>();
  for (const account of await tx.ledgerAccount.findMany({ where: { id: { in: lines.map((l) => l.accountId) } } })) accounts.set(account.id, account);
  const partyIds = lines.flatMap((l) => (l.partyId ? [l.partyId] : []));
  const parties = new Map((await tx.party.findMany({ where: { id: { in: partyIds } } })).map((p) => [p.id, p]));

  const settled = new Set<string>();
  const resolved: PostingLine[] = [];
  for (const [index, line] of lines.entries()) {
    const account = accounts.get(line.accountId);
    if (!account || !account.isActive) throw new ValidationError(`Line ${index + 1}: choose an account.`);
    const partyType = partyTypeForAccount(account.systemKey);
    if (!partyType) {
      resolved.push({ account: { id: account.id }, debit: line.debit, credit: line.credit, memo: line.memo });
      continue;
    }
    const party = line.partyId ? parties.get(line.partyId) : undefined;
    if (!party || party.type !== partyType) {
      throw new ValidationError(`Line ${index + 1}: choose the ${partyType === "SUPPLIER" ? "supplier" : "customer"} for ${account.name}.`);
    }
    // Paying a supplier is a debit, receiving from a customer a credit; both settle the oldest dues first.
    const settles = partyType === "SUPPLIER" ? line.debit : line.credit;
    if (settles > 0) {
      if (settled.has(party.id)) throw new ValidationError(`${party.name} is on two lines. Put the whole amount on one line.`);
      settled.add(party.id);
      resolved.push(...(await settleOldestFirst(tx, partyType, party.id, settles)).map((l) => ({ ...l, memo: line.memo })));
    } else resolved.push({ account: { id: account.id }, partyId: party.id, debit: line.debit, credit: line.credit, memo: line.memo });
  }
  return resolved;
}

/** Save a payment, receipt, contra or journal voucher typed in by staff. */
export async function createVoucher(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = voucherSchema.parse(raw);
  const sourceKey = `manual:${input.idempotencyKey}`;

  return withTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${sourceKey}, 0))`;
    const existing = await tx.voucher.findUnique({ where: { sourceKey }, select: { id: true, number: true } });
    if (existing) return { ...existing, duplicate: true };

    const common = { date: input.date, narration: input.narration, reference: input.reference, sourceKey, createdById: actor.id };
    let posting: Posting;
    if (input.type === "CONTRA") {
      if (input.fromAccountId === input.toAccountId) throw new ValidationError("Choose two different accounts.", { toAccountId: ["Choose another account."] });
      const from = await requireMoneyAccount(tx, input.fromAccountId, "fromAccountId");
      const to = await requireMoneyAccount(tx, input.toAccountId, "toAccountId");
      posting = {
        ...common,
        type: "CONTRA",
        narration: input.narration ?? `${from.name} to ${to.name}`,
        lines: [
          { account: { id: to.id }, debit: input.amount },
          { account: { id: from.id }, credit: input.amount },
        ],
      };
    } else if (input.type === "JOURNAL") {
      const entered = input.lines.map((l) => ({ ...l, debit: l.debit ?? 0, credit: l.credit ?? 0 })).filter((l) => l.debit > 0 || l.credit > 0);
      posting = { ...common, type: "JOURNAL", lines: await resolveLines(tx, entered) };
    } else {
      const money = await requireMoneyAccount(tx, input.moneyAccountId);
      if (input.lines.some((l) => l.accountId === money.id)) throw new ValidationError(`${money.name} is already the account the money moves through.`);
      const paying = input.type === "PAYMENT";
      const total = input.lines.reduce((sum, l) => sum + l.amount, 0);
      const lines = await resolveLines(tx, input.lines.map((l) => ({ ...l, debit: paying ? l.amount : 0, credit: paying ? 0 : l.amount })));
      const moneyLine: PostingLine = { account: { id: money.id }, debit: paying ? 0 : total, credit: paying ? total : 0 };
      posting = { ...common, type: input.type, lines: paying ? [...lines, moneyLine] : [moneyLine, ...lines] };
    }

    const partyIds = new Set(posting.lines.flatMap((l) => (l.partyId ? [l.partyId] : [])));
    if (partyIds.size === 1) posting.partyId = [...partyIds][0];
    const [voucher] = await postVouchers(tx, [posting]);
    await writeAudit(tx, actor, { action: "accounting.voucher", entityType: "Voucher", entityId: voucher!.id, metadata: { number: voucher!.number, type: input.type } });
    return { ...voucher!, duplicate: false };
  });
}

/** Mark vouchers void and recalculate the bills they had paid. The caller holds the checks. */
export async function markVoid(tx: Tx, actor: Actor, voucherIds: string[], reason: string) {
  if (!voucherIds.length) return;
  await tx.voucher.updateMany({
    where: { id: { in: voucherIds }, status: "POSTED" },
    data: { status: "VOID", voidedAt: new Date(), voidedById: actor.id, voidReason: reason },
  });
  await refreshPaidAmounts(tx, await tx.voucherLine.findMany({ where: { voucherId: { in: voucherIds } }, select: { purchaseId: true, salesInvoiceId: true } }));
}

/** Void a voucher typed in by staff, or a payment of a bill. Documents are voided from their own page. */
export async function voidVoucher(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = voidSchema.parse(raw);
  return withTransaction(db, async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Voucher" WHERE "id" = ${input.id} FOR UPDATE`;
    const voucher = await tx.voucher.findUnique({ where: { id: input.id }, include: { lines: { select: { purchaseId: true, salesInvoiceId: true } } } });
    if (!voucher) throw new NotFoundError("Voucher not found.");
    if (voucher.status === "VOID") return { changed: false };
    const blocked = voidBlockedReason(voucher);
    if (blocked) throw new ConflictError(blocked);

    // Same lock order as every other change to these bills: the bills first, then their totals.
    for (const line of voucher.lines) {
      if (line.purchaseId) await tx.$queryRaw`SELECT "id" FROM "Purchase" WHERE "id" = ${line.purchaseId} FOR UPDATE`;
      if (line.salesInvoiceId) await tx.$queryRaw`SELECT "id" FROM "SalesInvoice" WHERE "id" = ${line.salesInvoiceId} FOR UPDATE`;
    }
    await markVoid(tx, actor, [voucher.id], input.reason);
    if (voucher.sourceKey === OPENING_KEY) await tx.voucher.update({ where: { id: voucher.id }, data: { sourceKey: null } });
    await writeAudit(tx, actor, { action: "accounting.voucher-void", entityType: "Voucher", entityId: voucher.id, metadata: { number: voucher.number, reason: input.reason } });
    return { changed: true };
  });
}

/** Why a voucher cannot be voided by itself, or null when it can. */
export function voidBlockedReason(voucher: { type: VoucherType; orderId: string | null; purchaseId: string | null; salesInvoiceId: string | null }): string | null {
  if (voucher.orderId) return "This voucher follows a website order. Change the order instead: cancel, return or refund it.";
  if (voucher.type === "PURCHASE") return "Void the purchase itself, so its stock is taken back too.";
  if (voucher.type === "SALES") return "Void the invoice itself, so its stock is put back too.";
  if (voucher.type === "PURCHASE_RETURN" || voucher.type === "SALES_RETURN") return "A return has already changed the stock, so it cannot be voided.";
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Queries
// ─────────────────────────────────────────────────────────────────────────────

export type VoucherFilters = { q?: string; types?: VoucherType[]; status?: PostingStatus; from?: Date; to?: Date; page: number; pageSize: number };

export async function listVouchers(db: Db, filters: VoucherFilters) {
  const q = filters.q?.trim();
  const contains = q ? { contains: q, mode: "insensitive" as const } : undefined;
  const where: Prisma.VoucherWhereInput = {
    ...(filters.types?.length ? { type: { in: filters.types } } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.from || filters.to ? { date: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } } : {}),
    ...(contains ? { OR: [{ number: contains }, { narration: contains }, { reference: contains }, { party: { name: contains } }] } : {}),
  };
  const [rows, total, sum] = await Promise.all([
    db.voucher.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }, { number: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      include: {
        party: { select: { id: true, name: true } },
        lines: { orderBy: { sortOrder: "asc" }, select: { debit: true, credit: true, account: { select: { name: true } } } },
      },
    }),
    db.voucher.count({ where }),
    db.voucher.aggregate({ where: { AND: [where, { status: "POSTED" }] }, _sum: { amount: true } }),
  ]);
  return { rows, total, amount: sum._sum.amount };
}

export const voucherInclude = {
  party: { select: { id: true, name: true, type: true } },
  order: { select: { id: true, orderNumber: true } },
  purchase: { select: { id: true, number: true } },
  salesInvoice: { select: { id: true, number: true } },
  createdBy: { select: { name: true } },
  voidedBy: { select: { name: true } },
  lines: {
    orderBy: { sortOrder: "asc" },
    include: {
      account: { select: { id: true, code: true, name: true, systemKey: true, isMoney: true } },
      party: { select: { id: true, name: true } },
      purchase: { select: { id: true, number: true } },
      salesInvoice: { select: { id: true, number: true } },
    },
  },
} satisfies Prisma.VoucherInclude;

export async function getVoucher(db: Db, id: string) {
  return db.voucher.findUnique({ where: { id }, include: voucherInclude });
}
export type VoucherDetail = NonNullable<Awaited<ReturnType<typeof getVoucher>>>;

/** Active accounts and parties to choose from in the forms. */
export async function formChoices(db: Db) {
  const [accounts, parties] = await Promise.all([
    db.ledgerAccount.findMany({ where: { isActive: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, type: true, systemKey: true, isMoney: true } }),
    db.party.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, phone: true, type: true } }),
  ]);
  return { accounts, parties };
}
export type AccountChoice = Awaited<ReturnType<typeof formChoices>>["accounts"][number];
export type PartyChoice = Awaited<ReturnType<typeof formChoices>>["parties"][number];
