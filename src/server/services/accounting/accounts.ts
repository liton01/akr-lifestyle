import { Prisma, type PrismaClient } from "@prisma/client";
import { ConflictError, NotFoundError, ValidationError, isUniqueViolation } from "@/lib/errors";
import { fromMinor, toMinor } from "@/lib/money";
import type { Actor } from "@/lib/permissions";
import { accountSchema, openingSchema, stockMatchSchema } from "@/lib/validation/accounting";
import { writeAudit } from "@/server/audit";
import { withTransaction, type Db } from "@/server/db";
import { assertPermission } from "@/server/services/authz";
import { postVouchers, type PostingLine } from "./books";
import { accountBalances } from "./reports";
import { markVoid, OPENING_KEY } from "./vouchers";

// ─────────────────────────────────────────────────────────────────────────────
// Chart of accounts
// ─────────────────────────────────────────────────────────────────────────────

export async function saveAccount(db: Db, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = accountSchema.parse(raw);
  const isMoney = input.isMoney && input.type === "ASSET";
  try {
    if (!input.id) {
      const account = await db.ledgerAccount.create({ data: { code: input.code, name: input.name, type: input.type, isMoney, description: input.description } });
      await writeAudit(db, actor, { action: "accounting.account", entityType: "LedgerAccount", entityId: account.id, metadata: { code: account.code, name: account.name } });
      return account;
    }
    const existing = await db.ledgerAccount.findUnique({ where: { id: input.id }, include: { _count: { select: { lines: true } } } });
    if (!existing) throw new NotFoundError("Account not found.");
    if (existing.type !== input.type && (existing.systemKey || existing._count.lines > 0)) {
      throw new ConflictError("The type cannot change once an account is in use. Add a new account instead.");
    }
    const account = await db.ledgerAccount.update({
      where: { id: input.id },
      data: { code: input.code, name: input.name, type: input.type, description: input.description, ...(existing.systemKey ? {} : { isMoney }) },
    });
    await writeAudit(db, actor, { action: "accounting.account-update", entityType: "LedgerAccount", entityId: account.id, metadata: { code: account.code, name: account.name } });
    return account;
  } catch (error) {
    if (isUniqueViolation(error, "code")) throw new ValidationError("Another account already has this code.", { code: ["Already used."] });
    throw error;
  }
}

export async function setAccountActive(db: Db, actor: Actor, id: string, isActive: boolean) {
  assertPermission(actor, "accounting:manage");
  const account = await db.ledgerAccount.findUnique({ where: { id } });
  if (!account) throw new NotFoundError("Account not found.");
  if (account.systemKey && !isActive) throw new ConflictError("The store posts to this account by itself, so it stays on.");
  await db.ledgerAccount.update({ where: { id }, data: { isActive } });
  await writeAudit(db, actor, { action: isActive ? "accounting.account-show" : "accounting.account-hide", entityType: "LedgerAccount", entityId: id });
}

export async function deleteAccount(db: Db, actor: Actor, id: string) {
  assertPermission(actor, "accounting:manage");
  const account = await db.ledgerAccount.findUnique({ where: { id }, include: { _count: { select: { lines: true } } } });
  if (!account) throw new NotFoundError("Account not found.");
  if (account.systemKey || account._count.lines > 0) throw new ConflictError("This account is in use. Hide it instead.");
  await db.ledgerAccount.delete({ where: { id } });
  await writeAudit(db, actor, { action: "accounting.account-delete", entityType: "LedgerAccount", entityId: id, metadata: { code: account.code, name: account.name } });
}

// ─────────────────────────────────────────────────────────────────────────────
// Opening balances
// ─────────────────────────────────────────────────────────────────────────────

/** Accounts whose starting amount is typed in. Stock, dues and advances have their own ways in. */
const OPENING_WHERE = {
  isActive: true,
  type: { in: ["ASSET", "LIABILITY"] },
  OR: [{ systemKey: null }, { systemKey: { notIn: ["RECEIVABLE", "INVENTORY", "PAYABLE", "ADVANCE"] } }],
} satisfies Prisma.LedgerAccountWhereInput;

export async function openingBalances(db: Db) {
  const [accounts, voucher] = await Promise.all([
    db.ledgerAccount.findMany({ where: OPENING_WHERE, orderBy: { code: "asc" } }),
    db.voucher.findUnique({ where: { sourceKey: OPENING_KEY }, include: { lines: true } }),
  ]);
  const amount = new Map(voucher?.lines.map((l) => [l.accountId, toMinor(l.debit) + toMinor(l.credit)]));
  return {
    voucher: voucher ? { id: voucher.id, number: voucher.number, date: voucher.date } : null,
    rows: accounts.map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type, isMoney: a.isMoney, amount: amount.get(a.id) ?? 0 })),
  };
}

/** What the business had and owed on its first day in the books. Saving again replaces the earlier entry. */
export async function saveOpeningBalances(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = openingSchema.parse(raw);
  return withTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${OPENING_KEY}, 0))`;
    const accounts = new Map((await tx.ledgerAccount.findMany({ where: OPENING_WHERE })).map((a) => [a.id, a]));
    const lines: PostingLine[] = [];
    let capital = 0;
    for (const { accountId, amount } of input.amounts) {
      const account = accounts.get(accountId);
      if (!account) throw new ValidationError("One of the accounts has changed. Refresh the page and try again.");
      if (amount === 0) continue;
      const asset = account.type === "ASSET";
      capital += asset ? amount : -amount;
      lines.push({ account: { id: account.id }, ...(asset ? { debit: amount } : { credit: amount }) });
    }

    const existing = await tx.voucher.findUnique({ where: { sourceKey: OPENING_KEY }, select: { id: true } });
    if (existing) {
      await markVoid(tx, actor, [existing.id], "Replaced by new opening balances");
      await tx.voucher.update({ where: { id: existing.id }, data: { sourceKey: null } });
    }
    if (!lines.length) return { number: null };
    lines.push({ account: "CAPITAL", ...(capital >= 0 ? { credit: capital } : { debit: -capital }) });
    const [voucher] = await postVouchers(tx, [{ type: "JOURNAL", date: input.date, narration: "Opening balances", sourceKey: OPENING_KEY, createdById: actor.id, lines }]);
    await writeAudit(tx, actor, { action: "accounting.opening-balances", entityType: "Voucher", entityId: voucher!.id, metadata: { number: voucher!.number } });
    return { number: voucher!.number };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Stock in the books
// ─────────────────────────────────────────────────────────────────────────────

export type StockCheck = {
  /** Units on the shelf at cost price. */
  onHand: number;
  /** Goods in website orders that are packed away or on the road: gone from the shelf, not yet sold. */
  inOrders: number;
  /** The "Stock of goods" balance in the books. */
  inBooks: number;
  difference: number;
  /** Product variants in stock without a cost price; they count as zero. */
  missingCost: number;
};

/** Compare the stock in the books with the real stock. They drift apart when stock is changed by hand. */
export async function stockCheck(db: Db): Promise<StockCheck> {
  const [stock, orders, balances] = await Promise.all([
    db.$queryRaw<{ value: Prisma.Decimal | null; missing: bigint }[]>`
      SELECT SUM(i."quantity" * COALESCE(v."costPrice", p."costPrice", 0)) AS "value",
             COUNT(*) FILTER (WHERE i."quantity" > 0 AND COALESCE(v."costPrice", p."costPrice") IS NULL) AS "missing"
      FROM "Inventory" i
      JOIN "ProductVariant" v ON v."id" = i."variantId"
      JOIN "Product" p ON p."id" = v."productId"`,
    db.$queryRaw<{ value: Prisma.Decimal | null }[]>`
      SELECT SUM(oi."quantity" * COALESCE(oi."costPriceSnapshot", 0)) AS "value"
      FROM "OrderItem" oi JOIN "Order" o ON o."id" = oi."orderId"
      WHERE o."deliveredAt" IS NULL AND o."stockRestoredAt" IS NULL AND o."status" NOT IN ('CANCELLED', 'RETURNED')`,
    accountBalances(db),
  ]);
  const onHand = stock[0]?.value ? toMinor(stock[0].value) : 0;
  const inOrders = orders[0]?.value ? toMinor(orders[0].value) : 0;
  const inBooks = balances.find((b) => b.systemKey === "INVENTORY")?.balance ?? 0;
  return { onHand, inOrders, inBooks, difference: onHand + inOrders - inBooks, missingCost: Number(stock[0]?.missing ?? 0) };
}

/** Bring the stock in the books in line with the real stock. */
export async function matchStock(db: PrismaClient, actor: Actor, raw: unknown, today: Date) {
  assertPermission(actor, "accounting:manage");
  const input = stockMatchSchema.parse(raw);
  return withTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('accounting:stock-match', 0))`;
    const { difference } = await stockCheck(tx);
    if (difference === 0) return { number: null };
    const other = input.reason === "OPENING" ? "CAPITAL" : "STOCK_ADJUSTMENT";
    const value = Math.abs(difference);
    const [voucher] = await postVouchers(tx, [
      {
        type: "JOURNAL",
        date: today,
        narration: input.reason === "OPENING" ? "Stock already in the shop, at cost price" : "Stock corrected to the real count, at cost price",
        createdById: actor.id,
        lines: difference > 0 ? [{ account: "INVENTORY", debit: value }, { account: other, credit: value }] : [{ account: other, debit: value }, { account: "INVENTORY", credit: value }],
      },
    ]);
    await writeAudit(tx, actor, { action: "accounting.stock-match", entityType: "Voucher", entityId: voucher!.id, metadata: { number: voucher!.number, difference: fromMinor(difference), reason: input.reason } });
    return { number: voucher!.number };
  });
}
