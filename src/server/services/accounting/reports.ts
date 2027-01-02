import { Prisma, type LedgerAccountType, type VoucherType } from "@prisma/client";
import { ACCOUNT_TYPES, naturalBalance, type SystemAccount } from "@/lib/accounting";
import { toMinor } from "@/lib/money";
import type { Db } from "@/server/db";

/** Accounting reports. Amounts are poisha; dates are inclusive accounting days. Void vouchers never count. */

const minor = (value: Prisma.Decimal | null | undefined) => (value ? toMinor(value) : 0);

/** As text, so the database time zone can never shift the day. */
const sqlDay = (day: Date) => Prisma.sql`to_date(${day.toISOString().slice(0, 10)}, 'YYYY-MM-DD')`;

function dateRange(from?: Date, to?: Date): Prisma.Sql {
  return Prisma.sql`${from ? Prisma.sql`AND v."date" >= ${sqlDay(from)}` : Prisma.empty} ${to ? Prisma.sql`AND v."date" <= ${sqlDay(to)}` : Prisma.empty}`;
}

export type AccountBalance = {
  id: string;
  code: string;
  name: string;
  type: LedgerAccountType;
  systemKey: SystemAccount | null;
  isMoney: boolean;
  isActive: boolean;
  description: string | null;
  debit: number;
  credit: number;
  /** Positive on the account's normal side: assets and expenses by debit, the rest by credit. */
  balance: number;
  /** Lines ever posted, in any period, void ones included. */
  used: boolean;
};

/** Every account with its totals in the period (everything up to `to` when `from` is left out). */
export async function accountBalances(db: Db, range: { from?: Date; to?: Date } = {}): Promise<AccountBalance[]> {
  const rows = await db.$queryRaw<(Omit<AccountBalance, "debit" | "credit" | "balance"> & { debit: Prisma.Decimal | null; credit: Prisma.Decimal | null })[]>`
    SELECT a."id", a."code", a."name", a."type"::text AS "type", a."systemKey", a."isMoney", a."isActive", a."description",
           t."debit", t."credit", EXISTS (SELECT 1 FROM "VoucherLine" x WHERE x."accountId" = a."id") AS "used"
    FROM "LedgerAccount" a
    LEFT JOIN (
      SELECT l."accountId", SUM(l."debit") AS "debit", SUM(l."credit") AS "credit"
      FROM "VoucherLine" l JOIN "Voucher" v ON v."id" = l."voucherId"
      WHERE v."status" = 'POSTED' ${dateRange(range.from, range.to)}
      GROUP BY l."accountId"
    ) t ON t."accountId" = a."id"
    ORDER BY a."code"`;
  return rows.map((r) => {
    const debit = minor(r.debit);
    const credit = minor(r.credit);
    return { ...r, debit, credit, balance: naturalBalance(r.type, debit, credit) };
  });
}

const sum = (rows: { balance: number }[]) => rows.reduce((total, r) => total + r.balance, 0);

// ─────────────────────────────────────────────────────────────────────────────
// Trial balance
// ─────────────────────────────────────────────────────────────────────────────

export type TrialBalance = { rows: { id: string; code: string; name: string; type: LedgerAccountType; debit: number; credit: number }[]; debit: number; credit: number };

export async function trialBalance(db: Db, asOf: Date): Promise<TrialBalance> {
  const rows = (await accountBalances(db, { to: asOf }))
    .map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type, debit: Math.max(a.debit - a.credit, 0), credit: Math.max(a.credit - a.debit, 0) }))
    .filter((r) => r.debit !== 0 || r.credit !== 0);
  return { rows, debit: rows.reduce((t, r) => t + r.debit, 0), credit: rows.reduce((t, r) => t + r.credit, 0) };
}

// ─────────────────────────────────────────────────────────────────────────────
// Profit and loss
// ─────────────────────────────────────────────────────────────────────────────

const SALES_ACCOUNTS: (SystemAccount | null)[] = ["SALES", "DELIVERY_INCOME", "SALES_DISCOUNT", "SALES_RETURNS"];
const GOODS_ACCOUNTS: (SystemAccount | null)[] = ["COGS", "STOCK_ADJUSTMENT"];

export type ProfitAndLoss = {
  sales: AccountBalance[];
  netSales: number;
  goods: AccountBalance[];
  costOfGoods: number;
  grossProfit: number;
  otherIncome: AccountBalance[];
  otherIncomeTotal: number;
  expenses: AccountBalance[];
  expenseTotal: number;
  netProfit: number;
};

export async function profitAndLoss(db: Db, from: Date, to: Date): Promise<ProfitAndLoss> {
  const used = (await accountBalances(db, { from, to })).filter((a) => a.balance !== 0);
  const sales = used.filter((a) => SALES_ACCOUNTS.includes(a.systemKey));
  const goods = used.filter((a) => GOODS_ACCOUNTS.includes(a.systemKey));
  const otherIncome = used.filter((a) => a.type === "INCOME" && !sales.includes(a));
  const expenses = used.filter((a) => a.type === "EXPENSE" && !goods.includes(a));
  const netSales = sum(sales);
  const costOfGoods = sum(goods);
  const grossProfit = netSales - costOfGoods;
  const otherIncomeTotal = sum(otherIncome);
  const expenseTotal = sum(expenses);
  return { sales, netSales, goods, costOfGoods, grossProfit, otherIncome, otherIncomeTotal, expenses, expenseTotal, netProfit: grossProfit + otherIncomeTotal - expenseTotal };
}

// ─────────────────────────────────────────────────────────────────────────────
// Balance sheet
// ─────────────────────────────────────────────────────────────────────────────

export type BalanceSheet = {
  assets: AccountBalance[];
  assetTotal: number;
  liabilities: AccountBalance[];
  liabilityTotal: number;
  equity: AccountBalance[];
  /** All income less all expenses up to the date; it belongs to the owner. */
  profit: number;
  equityTotal: number;
};

export async function balanceSheet(db: Db, asOf: Date): Promise<BalanceSheet> {
  const balances = await accountBalances(db, { to: asOf });
  const of = (type: LedgerAccountType) => balances.filter((a) => a.type === type && a.balance !== 0);
  const [assets, liabilities, equity] = [of("ASSET"), of("LIABILITY"), of("EQUITY")];
  const profit = sum(of("INCOME")) - sum(of("EXPENSE"));
  return { assets, assetTotal: sum(assets), liabilities, liabilityTotal: sum(liabilities), equity, profit, equityTotal: sum(equity) + profit };
}

// ─────────────────────────────────────────────────────────────────────────────
// Ledger (one account, or one supplier/customer)
// ─────────────────────────────────────────────────────────────────────────────

export type LedgerRow = {
  id: string;
  voucherId: string;
  number: string;
  type: VoucherType;
  date: Date;
  narration: string | null;
  /** The accounts on the other side of the voucher. */
  against: string;
  debit: number;
  credit: number;
  balance: number;
};

export type Ledger = { opening: number; rows: LedgerRow[]; debit: number; credit: number; closing: number; truncated: boolean };

export const LEDGER_MAX_ROWS = 3000;

/**
 * Entries of one account or party in the period, with the balance after each one. Balances are on the
 * side that is normal for it: money owned for an account such as cash, money owed for a supplier.
 */
export async function ledger(
  db: Db,
  target: { accountId: string; type: LedgerAccountType } | { partyId: string; partyType: "SUPPLIER" | "CUSTOMER" },
  from: Date,
  to: Date,
): Promise<Ledger> {
  const match = "accountId" in target ? Prisma.sql`l."accountId" = ${target.accountId}` : Prisma.sql`l."partyId" = ${target.partyId}`;
  const type: LedgerAccountType = "accountId" in target ? target.type : target.partyType === "SUPPLIER" ? "LIABILITY" : "ASSET";
  const [before, entries] = await Promise.all([
    db.$queryRaw<{ debit: Prisma.Decimal | null; credit: Prisma.Decimal | null }[]>`
      SELECT SUM(l."debit") AS "debit", SUM(l."credit") AS "credit"
      FROM "VoucherLine" l JOIN "Voucher" v ON v."id" = l."voucherId"
      WHERE ${match} AND v."status" = 'POSTED' AND v."date" < ${sqlDay(from)}`,
    // One row per voucher: a payment split over several bills is still one payment.
    db.$queryRaw<
      { voucherId: string; number: string; type: VoucherType; date: Date; narration: string | null; memo: string | null; against: string | null; debit: Prisma.Decimal; credit: Prisma.Decimal }[]
    >`
      SELECT v."id" AS "voucherId", v."number", v."type"::text AS "type", v."date", v."narration", MAX(l."memo") AS "memo",
             SUM(l."debit") AS "debit", SUM(l."credit") AS "credit",
             (SELECT string_agg(DISTINCT a."name", ', ') FROM "VoucherLine" o JOIN "LedgerAccount" a ON a."id" = o."accountId"
              WHERE o."voucherId" = v."id" AND (o."debit" > 0) <> (SUM(l."debit") >= SUM(l."credit"))) AS "against"
      FROM "VoucherLine" l JOIN "Voucher" v ON v."id" = l."voucherId"
      WHERE ${match} AND v."status" = 'POSTED' ${dateRange(from, to)}
      GROUP BY v."id"
      ORDER BY v."date", v."createdAt", v."number"
      LIMIT ${LEDGER_MAX_ROWS + 1}`,
  ]);
  const opening = naturalBalance(type, minor(before[0]?.debit), minor(before[0]?.credit));
  const truncated = entries.length > LEDGER_MAX_ROWS;
  let balance = opening;
  let debit = 0;
  let credit = 0;
  const rows = entries.slice(0, LEDGER_MAX_ROWS).map((e) => {
    const row = { debit: minor(e.debit), credit: minor(e.credit) };
    balance += naturalBalance(type, row.debit, row.credit);
    debit += row.debit;
    credit += row.credit;
    return {
      id: e.voucherId,
      voucherId: e.voucherId,
      number: e.number,
      type: e.type,
      date: e.date,
      narration: [e.narration, e.memo].filter(Boolean).join(" · ") || null,
      against: e.against ?? "",
      ...row,
      balance,
    };
  });
  return { opening, rows, debit, credit, closing: balance, truncated };
}

// ─────────────────────────────────────────────────────────────────────────────
// Overview
// ─────────────────────────────────────────────────────────────────────────────

export async function accountingOverview(db: Db, from: Date, to: Date) {
  const [now, period, purchases, recent] = await Promise.all([
    accountBalances(db),
    profitAndLoss(db, from, to),
    db.purchase.aggregate({ where: { status: "POSTED", date: { gte: from, lte: to } }, _sum: { total: true, returnedAmount: true }, _count: true }),
    db.voucher.findMany({ orderBy: [{ createdAt: "desc" }, { number: "desc" }], take: 8, include: { party: { select: { name: true } } } }),
  ]);
  const balanceOf = (key: SystemAccount) => now.find((a) => a.systemKey === key)?.balance ?? 0;
  const money = now.filter((a) => a.isMoney && (a.isActive || a.balance !== 0));
  return {
    money,
    moneyTotal: sum(money),
    receivable: balanceOf("RECEIVABLE"),
    payable: balanceOf("PAYABLE"),
    advances: balanceOf("ADVANCE"),
    stock: balanceOf("INVENTORY"),
    profit: period,
    purchases: { total: minor(purchases._sum.total) - minor(purchases._sum.returnedAmount), count: purchases._count },
    recent,
  };
}

/** Accounts in the order reports list them: by type, then code. */
export function groupByType<T extends { type: LedgerAccountType }>(rows: T[]): { type: LedgerAccountType; rows: T[] }[] {
  return ACCOUNT_TYPES.map((type) => ({ type, rows: rows.filter((r) => r.type === type) })).filter((g) => g.rows.length);
}
