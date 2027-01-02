import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import type { SystemAccount } from "@/lib/accounting";
import { ConflictError, ForbiddenError, InsufficientStockError, ValidationError } from "@/lib/errors";
import { toMinor } from "@/lib/money";
import type { Actor } from "@/lib/permissions";
import { deleteAccount, matchStock, openingBalances, saveAccount, saveOpeningBalances, setAccountActive, stockCheck } from "@/server/services/accounting/accounts";
import { accountingDay, postVouchers, systemAccounts } from "@/server/services/accounting/books";
import { createInvoice, getInvoice, invoiceAmounts, listSales, returnInvoice, settleInvoice, voidInvoice } from "@/server/services/accounting/invoices";
import { listParties, partyBalances, saveParty } from "@/server/services/accounting/parties";
import { createPurchase, getPurchase, listPurchases, purchaseAmounts, returnPurchase, settlePurchase, voidPurchase } from "@/server/services/accounting/purchases";
import { accountBalances, accountingOverview, balanceSheet, ledger, profitAndLoss, trialBalance } from "@/server/services/accounting/reports";
import { syncStoreVouchers } from "@/server/services/accounting/store-sync";
import { createVoucher, listVouchers, voidVoucher } from "@/server/services/accounting/vouchers";
import { cancelOrder, markCodPaid, placeOrder, updateOrderStatus } from "@/server/services/orders";
import { createReturnRequest, receiveReturn, recordRefund, reviewReturn } from "@/server/services/returns";
import { checkoutInput, createActor, createProduct, fillCart, guestOwner, resetDatabase, seedBasics, SETTINGS, stockOf } from "./helpers";

const db = new PrismaClient();
afterAll(() => db.$disconnect());

const TZ = "Asia/Dhaka";
const DAY = "2026-12-15";
const FAR = accountingDay("2099-01-01");
const START = accountingDay("2000-01-01");

/** Balance of a system account in taka. */
async function balance(key: SystemAccount) {
  return (await accountBalances(db)).find((a) => a.systemKey === key)!.balance / 100;
}
async function balances<K extends SystemAccount>(...keys: K[]): Promise<Record<K, number>> {
  return Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await balance(k)]))) as Record<K, number>;
}
const accountId = async (key: SystemAccount) => (await systemAccounts(db))[key];
const named = async (name: string) => (await db.ledgerAccount.findFirstOrThrow({ where: { name } })).id;
const product = async (opts: { price?: number; stock?: number; cost?: number | null } = {}) => {
  const category = await db.category.create({ data: { name: "Bags", slug: randomUUID() } });
  const created = await createProduct(db, { categoryId: category.id, price: opts.price ?? 1000, stock: opts.stock ?? 0 });
  await db.product.update({ where: { id: created.product.id }, data: { costPrice: opts.cost === undefined ? null : opts.cost } });
  return created;
};
const costOf = async (productId: string) => Number((await db.product.findUniqueOrThrow({ where: { id: productId } })).costPrice);

let admin: Actor;
beforeEach(async () => {
  await resetDatabase(db);
  admin = await createActor(db, "ADMIN");
  await systemAccounts(db);
});

// Whatever a test did, the books must still balance.
afterEach(async () => {
  const trial = await trialBalance(db, FAR);
  expect(trial.debit).toBe(trial.credit);
  const sheet = await balanceSheet(db, FAR);
  expect(sheet.assetTotal).toBe(sheet.liabilityTotal + sheet.equityTotal);
});

const buy = (items: { variantId: string; quantity: number; unitCost: number | string }[], extra: Record<string, unknown> = {}) =>
  createPurchase(db, admin, { date: DAY, newPartyName: "Chawkbazar Traders", newPartyPhone: "01811111111", items, idempotencyKey: randomUUID(), ...extra });
const sell = (items: { variantId?: string; description?: string; quantity: number; unitPrice: number | string }[], extra: Record<string, unknown> = {}) =>
  createInvoice(db, admin, {
    date: DAY,
    customerName: "Karim",
    customerPhone: "01722222222",
    items: items.map((i) => ({ description: "Item", ...i })),
    idempotencyKey: randomUUID(),
    ...extra,
  });

describe("vouchers", () => {
  it("records expenses, income, transfers and journals", async () => {
    const [cash, bkash, rent, salary] = [await accountId("CASH"), await accountId("BKASH"), await named("Rent"), await named("Salaries and wages")];
    const capital = await accountId("CAPITAL");
    await createVoucher(db, admin, { type: "RECEIPT", date: DAY, moneyAccountId: cash, lines: [{ accountId: capital, amount: "50000" }], narration: "Owner put in money", idempotencyKey: randomUUID() });
    const payment = await createVoucher(db, admin, {
      type: "PAYMENT",
      date: DAY,
      moneyAccountId: cash,
      lines: JSON.stringify([{ accountId: rent, amount: "12000", memo: "December" }, { accountId: salary, amount: "8000.50" }]),
      idempotencyKey: randomUUID(),
    });
    expect(payment.number).toBe("PV-00001");
    await createVoucher(db, admin, { type: "CONTRA", date: DAY, fromAccountId: cash, toAccountId: bkash, amount: "5000", idempotencyKey: randomUUID() });
    await createVoucher(db, admin, {
      type: "JOURNAL",
      date: DAY,
      lines: [{ accountId: salary, debit: "1000" }, { accountId: await named("Unpaid expenses"), credit: "1000" }, { accountId: rent }],
      idempotencyKey: randomUUID(),
    });
    expect(await balances("CASH", "BKASH", "CAPITAL")).toEqual({ CASH: 24999.5, BKASH: 5000, CAPITAL: 50000 });
    const pnl = await profitAndLoss(db, accountingDay("2026-12-01"), accountingDay("2026-12-31"));
    expect(pnl).toMatchObject({ netSales: 0, expenseTotal: 2100050, netProfit: -2100050 });
  });

  it("refuses anything that does not balance, and bad accounts, dates and roles", async () => {
    const [cash, rent] = [await accountId("CASH"), await named("Rent")];
    const journal = (lines: unknown[]) => createVoucher(db, admin, { type: "JOURNAL", date: DAY, lines, idempotencyKey: randomUUID() });
    await expect(journal([{ accountId: rent, debit: "100" }, { accountId: cash, credit: "99" }])).rejects.toBeInstanceOf(ValidationError);
    await expect(journal([{ accountId: rent, debit: "100", credit: "100" }, { accountId: cash, credit: "50" }, { accountId: cash, debit: "50" }])).rejects.toBeInstanceOf(ValidationError);
    await expect(journal([{ accountId: rent, debit: "-5" }, { accountId: cash, credit: "-5" }])).rejects.toBeInstanceOf(ZodError);

    const pay = (over: Record<string, unknown>, actor = admin) =>
      createVoucher(db, actor, { type: "PAYMENT", date: DAY, moneyAccountId: cash, lines: [{ accountId: rent, amount: "10" }], idempotencyKey: randomUUID(), ...over });
    await expect(pay({ moneyAccountId: rent })).rejects.toBeInstanceOf(ValidationError);
    await expect(pay({ lines: [{ accountId: cash, amount: "10" }] })).rejects.toBeInstanceOf(ValidationError);
    await expect(pay({ date: "2099-01-01" })).rejects.toBeInstanceOf(ZodError);
    await expect(pay({ date: "2026-13-45" })).rejects.toBeInstanceOf(ZodError);
    await expect(pay({ lines: [{ accountId: await accountId("PAYABLE"), amount: "10" }] })).rejects.toThrow(/choose the supplier/);
    await expect(pay({}, await createActor(db, "STORE_MANAGER"))).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.voucher.count()).toBe(0);
    // The database itself refuses a line with both or neither side.
    await expect(
      db.voucher.create({ data: { number: "X-1", type: "JOURNAL", date: accountingDay(DAY), amount: 1, lines: { create: [{ accountId: cash, debit: 1, credit: 1 }] } } }),
    ).rejects.toThrow(/VoucherLine_one_side/);
  });

  it("saves a double click once and numbers vouchers without gaps, even at the same moment", async () => {
    const [cash, rent] = [await accountId("CASH"), await named("Rent")];
    const key = randomUUID();
    const pay = (idempotencyKey: string) => createVoucher(db, admin, { type: "PAYMENT", date: DAY, moneyAccountId: cash, lines: [{ accountId: rent, amount: "10" }], idempotencyKey });
    const same = await Promise.all([pay(key), pay(key), pay(key)]);
    expect(new Set(same.map((v) => v.id)).size).toBe(1);
    await Promise.all(Array.from({ length: 6 }, () => pay(randomUUID())));
    const numbers = (await db.voucher.findMany({ orderBy: { number: "asc" } })).map((v) => v.number);
    expect(numbers).toEqual(["PV-00001", "PV-00002", "PV-00003", "PV-00004", "PV-00005", "PV-00006", "PV-00007"]);
  });

  it("voids a voucher once: it stays on record but counts nowhere", async () => {
    const [cash, rent] = [await accountId("CASH"), await named("Rent")];
    const { id } = await createVoucher(db, admin, { type: "PAYMENT", date: DAY, moneyAccountId: cash, lines: [{ accountId: rent, amount: "700" }], idempotencyKey: randomUUID() });
    expect(await balance("CASH")).toBe(-700);
    await expect(voidVoucher(db, admin, { id, reason: "" })).rejects.toBeInstanceOf(ZodError);
    expect(await voidVoucher(db, admin, { id, reason: "Typed twice" })).toEqual({ changed: true });
    expect(await voidVoucher(db, admin, { id, reason: "Typed twice" })).toEqual({ changed: false });
    expect(await balance("CASH")).toBe(0);
    const { rows, total, amount } = await listVouchers(db, { page: 1, pageSize: 20 });
    expect(total).toBe(1);
    expect(amount).toBeNull();
    expect(rows[0]).toMatchObject({ status: "VOID", voidReason: "Typed twice" });
  });
});

describe("purchases", () => {
  it("adds stock, averages the cost price and owes the supplier the rest", async () => {
    const { product: bag, variant } = await product({ stock: 10, cost: 500 });
    const { id, number } = await buy([{ variantId: variant.id, quantity: 10, unitCost: "600" }], { discount: "100", otherCost: "300", paidAmount: "2000", moneyAccountId: await accountId("BKASH"), supplierInvoiceNo: "B-77" });
    expect(number).toBe("PUR-00001");
    expect(await stockOf(db, variant.id)).toBe(20);
    // (10 × 500 + 6000 − 100 + 300) ÷ 20
    expect(await costOf(bag.id)).toBe(560);
    expect(await balances("INVENTORY", "PAYABLE", "BKASH")).toEqual({ INVENTORY: 6200, PAYABLE: 4200, BKASH: -2000 });
    const purchase = (await getPurchase(db, id))!;
    expect(purchaseAmounts(purchase)).toEqual({ total: 620000, paidAmount: 200000, returnedAmount: 0, due: 420000 });
    expect(await db.inventoryMovement.findFirst({ where: { type: "PURCHASE" } })).toMatchObject({ quantityBefore: 10, quantityAfter: 20, reason: "Purchase PUR-00001 from Chawkbazar Traders" });
    // The stock that was there before is not in the books yet; the check shows exactly that.
    expect((await stockCheck(db)).difference).toBe(500000);
  });

  it("keeps the cost of products with options on the variant", async () => {
    const { product: bag, variant } = await product({ cost: 400 });
    await db.productVariant.update({ where: { id: variant.id }, data: { isDefault: false, name: "Black" } });
    await buy([{ variantId: variant.id, quantity: 4, unitCost: "250" }]);
    expect(Number((await db.productVariant.findUniqueOrThrow({ where: { id: variant.id } })).costPrice)).toBe(250);
    expect(await costOf(bag.id)).toBe(400);
  });

  it("is saved once when submitted twice, and the supplier is found again by phone", async () => {
    const { variant } = await product();
    const idempotencyKey = randomUUID();
    const [a, b] = await Promise.all([1, 2].map(() => buy([{ variantId: variant.id, quantity: 3, unitCost: 100 }], { idempotencyKey })));
    expect(a!.id).toBe(b!.id);
    expect(await stockOf(db, variant.id)).toBe(3);
    await buy([{ variantId: variant.id, quantity: 1, unitCost: 100 }], { newPartyName: "Chawkbazar", newPartyPhone: "+880 1811-111111" });
    expect(await db.party.count()).toBe(1);
    expect((await listPurchases(db, { page: 1, pageSize: 10 })).total).toBe(2);
  });

  it("refuses impossible purchases without changing anything", async () => {
    const { variant } = await product();
    const line = { variantId: variant.id, quantity: 1, unitCost: 100 };
    await expect(buy([line, line])).rejects.toThrow(/two lines/);
    await expect(buy([line], { discount: "101" })).rejects.toBeInstanceOf(ValidationError);
    await expect(buy([line], { paidAmount: "101", moneyAccountId: await accountId("CASH") })).rejects.toBeInstanceOf(ValidationError);
    await expect(buy([line], { paidAmount: "50" })).rejects.toBeInstanceOf(ValidationError);
    await expect(buy([line], { newPartyName: "" })).rejects.toThrow(/supplier/);
    await expect(buy([{ ...line, variantId: "gone" }])).rejects.toThrow(/no longer exists/);
    await expect(buy([])).rejects.toBeInstanceOf(ZodError);
    await expect(createPurchase(db, await createActor(db, "INVENTORY_MANAGER"), {})).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.purchase.count()).toBe(0);
    expect(await db.party.count()).toBe(0);
    expect(await stockOf(db, variant.id)).toBe(0);
  });

  it("is paid in parts, never more than is due", async () => {
    const { variant } = await product();
    const { id } = await buy([{ variantId: variant.id, quantity: 10, unitCost: 100 }]);
    const pay = (amount: string, idempotencyKey = randomUUID()) => accountId("CASH").then((moneyAccountId) => settlePurchase(db, admin, { id, date: DAY, amount, moneyAccountId, idempotencyKey }));
    const key = randomUUID();
    await Promise.all([pay("400", key), pay("400", key)]);
    expect(await balance("PAYABLE")).toBe(600);
    await expect(pay("601")).rejects.toThrow(/600/);
    // Two different payments at once cannot both take the last due.
    const results = await Promise.allSettled([pay("600"), pay("600")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(purchaseAmounts((await getPurchase(db, id))!).due).toBe(0);
    await expect(pay("1")).rejects.toBeInstanceOf(ConflictError);
  });

  it("sends goods back to the supplier, who then returns the money", async () => {
    const { variant } = await product();
    const { id } = await buy([{ variantId: variant.id, quantity: 3, unitCost: "100" }], { discount: "50", paidAmount: "250", moneyAccountId: await accountId("CASH") });
    const item = (await getPurchase(db, id))!.items[0]!;
    const back = (quantity: number) => returnPurchase(db, admin, { id, date: DAY, items: [{ itemId: item.id, quantity }], idempotencyKey: randomUUID() });
    await back(1);
    await back(2);
    await expect(back(1)).rejects.toThrow(/At most 0/);
    expect(await stockOf(db, variant.id)).toBe(0);
    const amounts = purchaseAmounts((await getPurchase(db, id))!);
    expect(amounts).toEqual({ total: 25000, paidAmount: 25000, returnedAmount: 25000, due: -25000 });
    expect(await balance("PAYABLE")).toBe(-250);
    expect(Math.abs(await balance("INVENTORY"))).toBeLessThan(0.05);
    await settlePurchase(db, admin, { id, date: DAY, amount: "250", moneyAccountId: await accountId("CASH"), idempotencyKey: randomUUID() });
    expect(await balances("PAYABLE", "CASH")).toEqual({ PAYABLE: 0, CASH: 0 });
    await expect(voidPurchase(db, admin, { id, reason: "Too late" })).rejects.toBeInstanceOf(ConflictError);
  });

  it("can be voided while the goods are still in stock, undoing stock, cost and payment", async () => {
    const { product: bag, variant } = await product({ stock: 5, cost: 300 });
    const first = await buy([{ variantId: variant.id, quantity: 5, unitCost: 500 }], { paidAmount: "1000", moneyAccountId: await accountId("CASH") });
    expect(await costOf(bag.id)).toBe(400);
    const [a, b] = await Promise.all([1, 2].map(() => voidPurchase(db, admin, { id: first.id, reason: "Wrong supplier" })));
    expect([a!.changed, b!.changed].sort()).toEqual([false, true]);
    expect(await stockOf(db, variant.id)).toBe(5);
    expect(await costOf(bag.id)).toBe(300);
    expect(await balances("INVENTORY", "PAYABLE", "CASH")).toEqual({ INVENTORY: 0, PAYABLE: 0, CASH: 0 });

    const second = await buy([{ variantId: variant.id, quantity: 5, unitCost: 500 }]);
    await sell([{ variantId: variant.id, quantity: 7, unitPrice: 900 }]);
    await expect(voidPurchase(db, admin, { id: second.id, reason: "Mistake" })).rejects.toThrow(/Only 3 of the 5/);
    expect(await stockOf(db, variant.id)).toBe(3);
  });

  it("splits one payment to a supplier over the oldest bills", async () => {
    const { variant } = await product();
    const first = await buy([{ variantId: variant.id, quantity: 1, unitCost: 1000 }], { date: "2026-12-02" });
    const second = await buy([{ variantId: variant.id, quantity: 1, unitCost: 500 }], { date: "2026-12-01" });
    const party = await db.party.findFirstOrThrow();
    const pay = async (amount: string) =>
      createVoucher(db, admin, { type: "PAYMENT", date: DAY, moneyAccountId: await accountId("BANK"), lines: [{ accountId: await accountId("PAYABLE"), partyId: party.id, amount }], idempotencyKey: randomUUID() });
    const due = async (id: string) => purchaseAmounts((await getPurchase(db, id))!).due / 100;
    const voucher = await pay("800");
    expect([await due(first.id), await due(second.id)]).toEqual([700, 0]);
    const advance = await pay("1000"); // 700 settles the bill, 300 is an advance
    expect([await due(first.id), await due(second.id)]).toEqual([0, 0]);
    expect((await partyBalances(db)).byParty.get(party.id)).toBe(-30000);
    await voidVoucher(db, admin, { id: voucher.id, reason: "Wrong bank" });
    expect([await due(first.id), await due(second.id)]).toEqual([300, 500]);
    // Voiding a bill keeps money that was really paid: it stays with the supplier as an advance.
    await voidPurchase(db, admin, { id: second.id, reason: "Never arrived" });
    expect((await db.voucher.findUniqueOrThrow({ where: { id: advance.id } })).status).toBe("POSTED");
    expect((await partyBalances(db)).byParty.get(party.id)).toBe(0);
  });
});

describe("staff invoices", () => {
  it("sells from stock with a due, and books the profit", async () => {
    const { product: bag, variant } = await product();
    await buy([{ variantId: variant.id, quantity: 10, unitCost: 400 }]);
    const { id, number } = await sell(
      [{ variantId: variant.id, quantity: 2, unitPrice: 1000 }, { description: "Gift wrap", quantity: 1, unitPrice: 50 }],
      { discount: "150", deliveryCharge: "60", paidAmount: "960", moneyAccountId: await accountId("CASH") },
    );
    expect(number).toBe("INV-00001");
    expect(await stockOf(db, variant.id)).toBe(8);
    expect((await db.product.findUniqueOrThrow({ where: { id: bag.id } })).soldCount).toBe(2);
    expect(await balances("RECEIVABLE", "CASH", "SALES", "SALES_DISCOUNT", "DELIVERY_INCOME", "COGS", "INVENTORY")).toEqual({
      RECEIVABLE: 1000,
      CASH: 960,
      SALES: 2050,
      SALES_DISCOUNT: -150,
      DELIVERY_INCOME: 60,
      COGS: 800,
      INVENTORY: 3200,
    });
    const pnl = await profitAndLoss(db, START, FAR);
    expect(pnl).toMatchObject({ netSales: 196000, costOfGoods: 80000, grossProfit: 116000, netProfit: 116000 });
    expect((await stockCheck(db)).difference).toBe(0);
    await settleInvoice(db, admin, { id, date: DAY, amount: "1000", moneyAccountId: await accountId("NAGAD"), idempotencyKey: randomUUID() });
    expect(invoiceAmounts((await getInvoice(db, id))!).due).toBe(0);
  });

  it("needs a customer only when money is due, and never oversells", async () => {
    const { variant } = await product({ stock: 2, cost: 100 });
    const walkIn = { customerName: "", customerPhone: "" };
    await expect(sell([{ variantId: variant.id, quantity: 1, unitPrice: 300 }], walkIn)).rejects.toThrow(/phone number/);
    const { id } = await sell([{ variantId: variant.id, quantity: 1, unitPrice: 300 }], { ...walkIn, paidAmount: "300", moneyAccountId: await accountId("CASH") });
    expect((await getInvoice(db, id))!.customerName).toBe("Walk-in customer");
    expect(await db.party.count()).toBe(0);
    await expect(sell([{ variantId: variant.id, quantity: 2, unitPrice: 300 }])).rejects.toBeInstanceOf(InsufficientStockError);
    await expect(sell([{ quantity: 1, unitPrice: 0 }])).rejects.toThrow(/above zero/);
    await expect(sell([{ quantity: 1, unitPrice: 5 }], { customerPhone: "123" })).rejects.toBeInstanceOf(ZodError);
    expect(await stockOf(db, variant.id)).toBe(1);
    // The last one in stock is sold once.
    const race = await Promise.allSettled([1, 2].map(() => sell([{ variantId: variant.id, quantity: 1, unitPrice: 300 }])));
    expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await stockOf(db, variant.id)).toBe(0);
  });

  it("takes goods back, with or without putting them on sale again, and refunds the customer", async () => {
    const { product: bag, variant } = await product({ stock: 3, cost: 100 });
    await matchStock(db, admin, { reason: "OPENING" }, accountingDay(DAY));
    const { id } = await sell([{ variantId: variant.id, quantity: 3, unitPrice: "333.33" }], { discount: "99.99", paidAmount: "900", moneyAccountId: await accountId("CASH") });
    const item = (await getInvoice(db, id))!.items[0]!;
    const back = (quantity: number, restock: boolean) => returnInvoice(db, admin, { id, date: DAY, items: [{ itemId: item.id, quantity }], restock, idempotencyKey: randomUUID() });
    await back(1, true);
    expect(await stockOf(db, variant.id)).toBe(1);
    await back(1, false); // damaged
    expect(await stockOf(db, variant.id)).toBe(1);
    expect((await db.product.findUniqueOrThrow({ where: { id: bag.id } })).soldCount).toBe(1);
    expect(await balances("COGS", "INVENTORY", "SALES_RETURNS", "RECEIVABLE")).toEqual({ COGS: 200, INVENTORY: 100, SALES_RETURNS: -600, RECEIVABLE: -600 });
    await expect(voidInvoice(db, admin, { id, reason: "Mistake" })).rejects.toBeInstanceOf(ConflictError);
    await settleInvoice(db, admin, { id, date: DAY, amount: "600", moneyAccountId: await accountId("CASH"), idempotencyKey: randomUUID() });
    expect(await balances("CASH", "RECEIVABLE")).toEqual({ CASH: 300, RECEIVABLE: 0 });
    expect(await db.voucher.findFirst({ where: { type: "PAYMENT" } })).toMatchObject({ narration: "Refund to Karim for INV-00001" });
    await back(1, true);
    expect(invoiceAmounts((await getInvoice(db, id))!)).toMatchObject({ total: 90000, returnedAmount: 90000 });
  });

  it("is voided with its payment and stock, once", async () => {
    const { product: bag, variant } = await product({ stock: 3, cost: 100 });
    const { id } = await sell([{ variantId: variant.id, quantity: 2, unitPrice: 500 }], { paidAmount: "400", moneyAccountId: await accountId("CASH") });
    const own = await db.voucher.findFirstOrThrow({ where: { type: "SALES" } });
    await expect(voidVoucher(db, admin, { id: own.id, reason: "Nope" })).rejects.toThrow(/invoice itself/);
    await voidInvoice(db, admin, { id, reason: "Customer changed mind" });
    expect(await voidInvoice(db, admin, { id, reason: "Customer changed mind" })).toEqual({ changed: false });
    expect(await stockOf(db, variant.id)).toBe(3);
    expect((await db.product.findUniqueOrThrow({ where: { id: bag.id } })).soldCount).toBe(0);
    expect(await balances("CASH", "RECEIVABLE", "SALES", "COGS", "INVENTORY")).toEqual({ CASH: 0, RECEIVABLE: 0, SALES: 0, COGS: 0, INVENTORY: 0 });
    await expect(settleInvoice(db, admin, { id, date: DAY, amount: "1", moneyAccountId: await accountId("CASH"), idempotencyKey: randomUUID() })).rejects.toThrow(/void/);
  });
});

describe("website orders in the books", () => {
  async function order(method: "COD" | "SSLCOMMERZ" = "COD", quantity = 2) {
    const categoryId = (await db.category.findFirst())?.id ?? (await seedBasics(db)).child.id;
    const { variant, product: p } = await createProduct(db, { categoryId, price: 1000, stock: 10 }); // costs 600
    const coupon = await db.coupon.create({ data: { code: `C${randomUUID().slice(0, 4).toUpperCase()}`, type: "FIXED_AMOUNT", value: "100.00" } });
    const owner = guestOwner();
    await fillCart(db, owner, [{ variantId: variant.id, quantity }]);
    const placed = await placeOrder(db, checkoutInput({ paymentMethod: method, email: "a@b.com", couponCode: coupon.code }), { userId: null, owner, settings: SETTINGS, onlinePaymentAvailable: true });
    return { id: placed.order.id, total: placed.order.total / 100, variant, product: p };
  }
  const move = async (id: string, ...statuses: ("CONFIRMED" | "PROCESSING" | "PACKED" | "SHIPPED" | "DELIVERED" | "RETURNED")[]) => {
    for (const status of statuses) await updateOrderStatus(db, admin, id, { status });
  };
  const deliver = (id: string) => move(id, "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED");
  /** A verified online payment, as the gateway callback stores it. */
  const payOnline = async (id: string) => {
    const { total } = await db.order.findUniqueOrThrow({ where: { id } });
    await db.payment.create({ data: { orderId: id, method: "SSLCOMMERZ", status: "SUCCEEDED", amount: total, transactionId: randomUUID(), verifiedAt: new Date() } });
    await db.order.update({ where: { id }, data: { paymentStatus: "PAID", paidAmount: total } });
  };
  const sync = () => syncStoreVouchers(db, TZ);
  const returnAll = async (id: string, restock: boolean) => {
    const items = await db.orderItem.findMany({ where: { orderId: id } });
    const request = await createReturnRequest(db, { type: "STAFF", actor: admin }, { orderId: id, reason: "Did not like it", items: items.map((i) => ({ orderItemId: i.id, quantity: i.quantity })) }, { returnWindowDays: 7, timeZone: TZ });
    await reviewReturn(db, admin, request.id, "APPROVE", null);
    await receiveReturn(db, admin, request.id, restock ? "all" : []);
  };

  it("books nothing until delivery, then the sale, then the cash, each exactly once", async () => {
    const { id, total } = await order();
    expect(total).toBe(1970); // 2000 − 100 + 70
    await matchStock(db, admin, { reason: "OPENING" }, accountingDay(DAY));
    expect(await sync()).toBe(0);
    await deliver(id);
    expect((await Promise.all([sync(), sync(), sync()])).reduce((a, b) => a + b)).toBe(1);
    expect(await balances("RECEIVABLE", "SALES", "SALES_DISCOUNT", "DELIVERY_INCOME", "COGS")).toEqual({ RECEIVABLE: 1970, SALES: 2000, SALES_DISCOUNT: -100, DELIVERY_INCOME: 70, COGS: 1200 });
    expect((await partyBalances(db)).websiteOrders).toBe(197000);
    await markCodPaid(db, admin, id);
    expect(await sync()).toBe(1);
    expect(await sync()).toBe(0);
    expect(await balances("RECEIVABLE", "CASH")).toEqual({ RECEIVABLE: 0, CASH: 1970 });
    expect((await stockCheck(db)).difference).toBe(0);
    const { rows } = await listSales(db, { source: "website", page: 1, pageSize: 10 });
    expect(rows).toMatchObject([{ number: "SV-00001", order: { id, customerName: "Rahim Uddin" } }]);
    await expect(voidVoucher(db, admin, { id: rows[0]!.id, reason: "Nope" })).rejects.toThrow(/website order/);
  });

  it("holds online payments as an advance until delivery, also when everything is added at once", async () => {
    const { id } = await order("SSLCOMMERZ");
    await payOnline(id);
    await sync();
    expect(await balances("GATEWAY", "ADVANCE", "SALES")).toEqual({ GATEWAY: 1970, ADVANCE: 1970, SALES: 0 });
    await deliver(id);
    await sync();
    expect(await balances("GATEWAY", "ADVANCE", "RECEIVABLE", "SALES")).toEqual({ GATEWAY: 1970, ADVANCE: 0, RECEIVABLE: 0, SALES: 2000 });

    const late = await order("SSLCOMMERZ");
    await payOnline(late.id);
    await deliver(late.id);
    await sync();
    expect(await balances("ADVANCE", "RECEIVABLE", "SALES")).toEqual({ ADVANCE: 0, RECEIVABLE: 0, SALES: 4000 });
  });

  it("gives the advance back when a paid order is cancelled and refunded", async () => {
    const { id, total } = await order("SSLCOMMERZ");
    await payOnline(id);
    await cancelOrder(db, id, { type: "STAFF", actor: admin }, "Out of stock");
    await recordRefund(db, admin, { orderId: id, amount: total * 100, method: "BKASH", reference: null, reason: "Cancelled", returnRequestId: null, idempotencyKey: randomUUID() });
    await sync();
    expect(await balances("ADVANCE", "GATEWAY", "BKASH", "SALES")).toEqual({ ADVANCE: 0, GATEWAY: 1970, BKASH: -1970, SALES: 0 });
  });

  it("takes returns and refunds off sales, and restocked goods off the cost", async () => {
    const { id } = await order();
    await deliver(id);
    await markCodPaid(db, admin, id);
    await returnAll(id, true);
    await recordRefund(db, admin, { orderId: id, amount: 190000, method: "CASH", reference: null, reason: "Returned", returnRequestId: null, idempotencyKey: randomUUID() });
    expect(await sync()).toBe(4);
    expect(await balances("CASH", "SALES_RETURNS", "COGS", "RECEIVABLE")).toEqual({ CASH: 70, SALES_RETURNS: -1900, COGS: 0, RECEIVABLE: 0 });
  });

  it("clears the due when an unpaid order comes back, and keeps the cost of damaged goods", async () => {
    const { id } = await order();
    await deliver(id);
    await returnAll(id, false);
    await sync();
    expect(await balances("RECEIVABLE", "SALES_RETURNS", "COGS")).toEqual({ RECEIVABLE: 0, SALES_RETURNS: -1970, COGS: 1200 });
    expect(await sync()).toBe(0);
  });

  it("books nothing for a parcel that was refused", async () => {
    const { id } = await order();
    await move(id, "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "RETURNED");
    expect(await sync()).toBe(0);
  });
});

describe("accounts, parties and opening balances", () => {
  it("adds, renames and protects accounts", async () => {
    const account = await saveAccount(db, admin, { code: "1025", name: "City Bank", type: "ASSET", isMoney: "on" });
    expect(account.isMoney).toBe(true);
    await expect(saveAccount(db, admin, { code: "1025", name: "Other", type: "ASSET" })).rejects.toBeInstanceOf(ValidationError);
    const cash = await accountId("CASH");
    await expect(setAccountActive(db, admin, cash, false)).rejects.toBeInstanceOf(ConflictError);
    await expect(deleteAccount(db, admin, cash)).rejects.toBeInstanceOf(ConflictError);
    await expect(saveAccount(db, admin, { id: cash, code: "1010", name: "Cash", type: "EXPENSE" })).rejects.toBeInstanceOf(ConflictError);
    expect(await saveAccount(db, admin, { id: cash, code: "1010", name: "Shop cash", type: "ASSET" })).toMatchObject({ name: "Shop cash", isMoney: true, systemKey: "CASH" });
    await createVoucher(db, admin, { type: "CONTRA", date: DAY, fromAccountId: cash, toAccountId: account.id, amount: "10", idempotencyKey: randomUUID() });
    await expect(deleteAccount(db, admin, account.id)).rejects.toThrow(/in use/);
    await setAccountActive(db, admin, account.id, false);
    await expect(createVoucher(db, admin, { type: "CONTRA", date: DAY, fromAccountId: cash, toAccountId: account.id, amount: "10", idempotencyKey: randomUUID() })).rejects.toBeInstanceOf(ValidationError);
    const spare = await saveAccount(db, admin, { code: "6950", name: "Donations", type: "EXPENSE", isMoney: "on" });
    expect(spare.isMoney).toBe(false);
    await deleteAccount(db, admin, spare.id);
  });

  it("sets and replaces opening balances against the owner's capital", async () => {
    const [cash, loans] = [await accountId("CASH"), await named("Loans")];
    await saveOpeningBalances(db, admin, { date: DAY, amounts: [{ accountId: cash, amount: "20000" }, { accountId: loans, amount: "5000" }] });
    await saveOpeningBalances(db, admin, { date: DAY, amounts: [{ accountId: cash, amount: "3000" }, { accountId: loans, amount: "5000" }] });
    expect(await balances("CASH", "CAPITAL")).toEqual({ CASH: 3000, CAPITAL: -2000 });
    const { voucher, rows } = await openingBalances(db);
    expect(voucher?.number).toBe("JV-00002");
    expect(rows.find((r) => r.id === loans)?.amount).toBe(500000);
    expect(rows.some((r) => r.name === "Supplier dues")).toBe(false);
    await voidVoucher(db, admin, { id: voucher!.id, reason: "Start again" });
    expect((await openingBalances(db)).voucher).toBeNull();
    await expect(saveOpeningBalances(db, admin, { date: DAY, amounts: [{ accountId: await accountId("PAYABLE"), amount: "1" }] })).rejects.toBeInstanceOf(ValidationError);
  });

  it("carries old dues of customers and suppliers, collected through a receipt", async () => {
    const today = accountingDay(DAY);
    const karim = await saveParty(db, admin, { type: "CUSTOMER", name: "Karim", phone: "+8801722222222", openingBalance: "500" }, today);
    await saveParty(db, admin, { type: "SUPPLIER", name: "Traders", openingBalance: "900" }, today);
    await expect(saveParty(db, admin, { type: "CUSTOMER", name: "Other", phone: "01722222222" }, today)).rejects.toBeInstanceOf(ConflictError);
    expect(await balances("RECEIVABLE", "PAYABLE", "CAPITAL")).toEqual({ RECEIVABLE: 500, PAYABLE: 900, CAPITAL: -400 });
    const invoice = await sell([{ quantity: 1, unitPrice: 300 }]); // found by phone
    expect((await getInvoice(db, invoice.id))!.partyId).toBe(karim.id);
    await createVoucher(db, admin, { type: "RECEIPT", date: DAY, moneyAccountId: await accountId("CASH"), lines: [{ accountId: await accountId("RECEIVABLE"), partyId: karim.id, amount: "450" }], idempotencyKey: randomUUID() });
    expect(invoiceAmounts((await getInvoice(db, invoice.id))!).due).toBe(0);
    const { rows } = await listParties(db, { type: "CUSTOMER", dueOnly: true });
    expect(rows).toMatchObject([{ id: karim.id, balance: 35000 }]);
    const statement = await ledger(db, { partyId: karim.id, partyType: "CUSTOMER" }, START, FAR);
    expect(statement.rows.map((r) => r.balance)).toEqual([50000, 80000, 35000]);
  });

  it("matches the stock in the books with the real stock", async () => {
    const { variant } = await product({ stock: 4, cost: 250 });
    await product({ stock: 2, cost: null });
    expect(await stockCheck(db)).toEqual({ onHand: 100000, inOrders: 0, inBooks: 0, difference: 100000, missingCost: 1 });
    await matchStock(db, admin, { reason: "OPENING" }, accountingDay(DAY));
    expect(await matchStock(db, admin, { reason: "OPENING" }, accountingDay(DAY))).toEqual({ number: null });
    expect(await balances("INVENTORY", "CAPITAL")).toEqual({ INVENTORY: 1000, CAPITAL: 1000 });
    await db.inventory.update({ where: { variantId: variant.id }, data: { quantity: 3 } }); // one broke
    await matchStock(db, admin, { reason: "ADJUSTMENT" }, accountingDay(DAY));
    expect(await balances("INVENTORY", "STOCK_ADJUSTMENT")).toEqual({ INVENTORY: 750, STOCK_ADJUSTMENT: 250 });
  });
});

describe("reports", () => {
  it("shows a ledger with opening, running and closing balance, and limits every report to its dates", async () => {
    const [cash, rent] = [await accountId("CASH"), await named("Rent")];
    const pay = (date: string, amount: string) => createVoucher(db, admin, { type: "PAYMENT", date, moneyAccountId: cash, lines: [{ accountId: rent, amount }], idempotencyKey: randomUUID() });
    await pay("2026-11-30", "100");
    await pay("2026-12-01", "20");
    await pay("2026-12-31", "3");
    await pay("2027-01-01", "4000");
    const [from, to] = [accountingDay("2026-12-01"), accountingDay("2026-12-31")];
    const book = await ledger(db, { accountId: cash, type: "ASSET" }, from, to);
    expect(book).toMatchObject({ opening: -10000, closing: -12300, debit: 0, credit: 2300, truncated: false });
    expect(book.rows.map((r) => [r.against, r.credit, r.balance])).toEqual([["Rent", 2000, -12000], ["Rent", 300, -12300]]);
    expect((await profitAndLoss(db, from, to)).netProfit).toBe(-2300);
    expect((await trialBalance(db, to)).debit).toBe(12300);
    expect((await balanceSheet(db, to)).profit).toBe(-12300);
    const overview = await accountingOverview(db, from, to);
    expect(overview).toMatchObject({ moneyTotal: -412300, receivable: 0, purchases: { total: 0, count: 0 } });
    expect(overview.recent).toHaveLength(4);
  });

  it("keeps a voucher out of the books when its posting fails", async () => {
    await expect(
      db.$transaction((tx) => postVouchers(tx, [{ type: "JOURNAL", date: accountingDay(DAY), lines: [{ account: "CASH", debit: 5 }, { account: "SALES", credit: 4 }] }])),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await db.voucher.count()).toBe(0);
    expect(toMinor("0")).toBe(0);
  });
});
