import { Prisma, type PrismaClient } from "@prisma/client";
import { amountDue } from "@/lib/accounting";
import { ConflictError, InsufficientStockError, NotFoundError, ValidationError } from "@/lib/errors";
import { allocateProportionally, formatBDT, fromMinor, toMinor, toMinorOrNull } from "@/lib/money";
import type { Actor } from "@/lib/permissions";
import { goodsReturnSchema, purchaseSchema, settlementSchema, voidSchema } from "@/lib/validation/accounting";
import { writeAudit } from "@/server/audit";
import { withTransaction, type Db, type Tx } from "@/server/db";
import { assertPermission } from "@/server/services/authz";
import { changeStock } from "@/server/services/inventory";
import { nextNumber, postVouchers, requireMoneyAccount } from "./books";
import { averageCost, inLockOrder, loadVariants, returnValue, setCost } from "./goods";
import { createParty, requireParty } from "./parties";
import { markVoid } from "./vouchers";

/** Poisha amounts of a stored purchase. */
export function purchaseAmounts(p: { total: Prisma.Decimal; returnedAmount: Prisma.Decimal; paidAmount: Prisma.Decimal }) {
  const amounts = { total: toMinor(p.total), returnedAmount: toMinor(p.returnedAmount), paidAmount: toMinor(p.paidAmount) };
  return { ...amounts, due: amountDue(amounts) };
}

async function lockPurchase(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Purchase" WHERE "id" = ${id} FOR UPDATE`;
  const purchase = await tx.purchase.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!purchase) throw new NotFoundError("Purchase not found.");
  return purchase;
}

/**
 * Record goods bought from a supplier: the goods go into stock, the product's cost price becomes the
 * average of what was in stock and what was bought, and the supplier is owed the total (less what is paid now).
 */
export async function createPurchase(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = purchaseSchema.parse(raw);
  if (new Set(input.items.map((i) => i.variantId)).size !== input.items.length) throw new ValidationError("The same product is on two lines. Put it on one line.");

  const lineTotals = input.items.map((i) => i.quantity * i.unitCost);
  const subtotal = lineTotals.reduce((a, b) => a + b, 0);
  const discount = input.discount ?? 0;
  const otherCost = input.otherCost ?? 0;
  const total = subtotal - discount + otherCost;
  const paid = input.paidAmount ?? 0;
  if (subtotal <= 0) throw new ValidationError("Enter the cost price of the products.");
  if (discount > subtotal) throw new ValidationError("The discount is more than the goods cost.", { discount: ["Too high."] });
  if (paid > total) throw new ValidationError(`The total is only ${formatBDT(total)}.`, { paidAmount: [`At most ${formatBDT(total)}.`] });

  return withTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey}, 0))`;
    const existing = await tx.purchase.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true, number: true } });
    if (existing) return { ...existing, duplicate: true };

    if (paid > 0) await requireMoneyAccount(tx, input.moneyAccountId ?? "");
    const party = input.partyId
      ? await requireParty(tx, input.partyId, "SUPPLIER")
      : await createParty(tx, actor, { type: "SUPPLIER", name: input.newPartyName ?? "", phone: input.newPartyPhone });
    const variants = await loadVariants(tx, input.items.map((i) => i.variantId));
    const number = await nextNumber(tx, "PURCHASE");

    const discountShares = allocateProportionally(discount, lineTotals);
    const otherShares = allocateProportionally(otherCost, lineTotals);
    const rows = input.items.map((item, index) => ({
      ...item,
      index,
      lineTotal: lineTotals[index]!,
      netTotal: lineTotals[index]! - discountShares[index]!,
      landed: lineTotals[index]! - discountShares[index]! + otherShares[index]!,
    }));

    const created: Prisma.PurchaseItemCreateWithoutPurchaseInput[] = [];
    for (const row of inLockOrder(rows)) {
      const variant = variants.get(row.variantId)!;
      const { before } = await changeStock(tx, {
        variantId: variant.id,
        sku: variant.sku,
        productName: variant.productName,
        quantity: row.quantity,
        type: "PURCHASE",
        reason: `Purchase ${number} from ${party.name}`,
        actorId: actor.id,
        dedupeKey: `purchase:${number}:${variant.id}`,
      });
      const costBefore = variant.cost;
      await setCost(tx, variant, averageCost(before, costBefore, row.quantity, row.landed));
      created.push({
        variant: { connect: { id: variant.id } },
        productName: variant.productName,
        variantName: variant.variantName,
        sku: variant.sku,
        quantity: row.quantity,
        unitCost: fromMinor(row.unitCost),
        lineTotal: fromMinor(row.lineTotal),
        netTotal: fromMinor(row.netTotal),
        costBefore: costBefore === null ? null : fromMinor(costBefore),
        costAfter: fromMinor(variant.cost!),
        sortOrder: row.index,
      });
    }

    const purchase = await tx.purchase.create({
      data: {
        number,
        idempotencyKey: input.idempotencyKey,
        date: input.date,
        partyId: party.id,
        supplierInvoiceNo: input.supplierInvoiceNo,
        subtotal: fromMinor(subtotal),
        discount: fromMinor(discount),
        otherCost: fromMinor(otherCost),
        total: fromMinor(total),
        note: input.note,
        createdById: actor.id,
        items: { create: created },
      },
    });
    const common = { date: input.date, partyId: party.id, createdById: actor.id };
    await postVouchers(tx, [
      {
        ...common,
        type: "PURCHASE",
        number,
        narration: `Goods bought from ${party.name}`,
        reference: input.supplierInvoiceNo,
        purchaseId: purchase.id,
        sourceKey: `purchase:${purchase.id}`,
        lines: [
          { account: "INVENTORY", debit: total },
          { account: "PAYABLE", credit: total, partyId: party.id },
        ],
      },
      ...(paid > 0
        ? [
            {
              ...common,
              type: "PAYMENT" as const,
              narration: `Paid to ${party.name} for ${number}`,
              lines: [
                { account: "PAYABLE" as const, debit: paid, partyId: party.id, purchaseId: purchase.id },
                { account: { id: input.moneyAccountId! }, credit: paid },
              ],
            },
          ]
        : []),
    ]);
    await writeAudit(tx, actor, { action: "accounting.purchase", entityType: "Purchase", entityId: purchase.id, metadata: { number, supplier: party.name, total: fromMinor(total) } });
    return { id: purchase.id, number, duplicate: false };
  });
}

/** Pay a purchase, or record the supplier paying money back when more was paid than is owed. */
export async function settlePurchase(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = settlementSchema.parse(raw);
  const sourceKey = `settle:${input.idempotencyKey}`;
  return withTransaction(db, async (tx) => {
    const purchase = await lockPurchase(tx, input.id);
    const existing = await tx.voucher.findUnique({ where: { sourceKey }, select: { number: true } });
    if (existing) return existing;
    if (purchase.status === "VOID") throw new ConflictError("This purchase is void.");
    const { due } = purchaseAmounts(purchase);
    if (due === 0) throw new ConflictError("This purchase is already settled.");
    const open = Math.abs(due);
    if (input.amount > open) throw new ValidationError(`Only ${formatBDT(open)} is open.`, { amount: [`At most ${formatBDT(open)}.`] });
    const money = await requireMoneyAccount(tx, input.moneyAccountId);
    const party = await requireParty(tx, purchase.partyId, "SUPPLIER");
    const paying = due > 0;
    const dues = { account: "PAYABLE" as const, partyId: party.id, purchaseId: purchase.id };
    const [voucher] = await postVouchers(tx, [
      {
        type: paying ? "PAYMENT" : "RECEIPT",
        date: input.date,
        narration: paying ? `Paid to ${party.name} for ${purchase.number}` : `Money back from ${party.name} for ${purchase.number}`,
        reference: input.reference,
        partyId: party.id,
        sourceKey,
        createdById: actor.id,
        lines: paying
          ? [{ ...dues, debit: input.amount }, { account: { id: money.id }, credit: input.amount }]
          : [{ account: { id: money.id }, debit: input.amount }, { ...dues, credit: input.amount }],
      },
    ]);
    await writeAudit(tx, actor, { action: "accounting.purchase-payment", entityType: "Purchase", entityId: purchase.id, metadata: { voucher: voucher!.number, amount: fromMinor(input.amount) } });
    return { number: voucher!.number };
  });
}

/** Send goods back to the supplier: they leave the stock and the supplier is owed that much less. */
export async function returnPurchase(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = goodsReturnSchema.parse(raw);
  const sourceKey = `purchase-return:${input.idempotencyKey}`;
  return withTransaction(db, async (tx) => {
    const purchase = await lockPurchase(tx, input.id);
    const existing = await tx.voucher.findUnique({ where: { sourceKey }, select: { number: true } });
    if (existing) return existing;
    if (purchase.status === "VOID") throw new ConflictError("This purchase is void.");

    const lines = input.items.map((line) => {
      const item = purchase.items.find((i) => i.id === line.itemId);
      if (!item) throw new ValidationError("An item does not belong to this purchase.");
      const left = item.quantity - item.returnedQuantity;
      if (line.quantity > left) throw new ValidationError(`At most ${left} of ${item.productName} can go back.`);
      if (!item.variantId) throw new ValidationError(`${item.productName} no longer exists in the catalogue.`);
      return { item, variantId: item.variantId, quantity: line.quantity };
    });
    if (new Set(lines.map((l) => l.item.id)).size !== lines.length) throw new ValidationError("Each item can be listed once.");

    const variants = await loadVariants(tx, lines.map((l) => l.variantId));
    const number = await nextNumber(tx, "PURCHASE_RETURN");
    let value = 0;
    let stockValue = 0;
    for (const { item, variantId, quantity } of inLockOrder(lines)) {
      const variant = variants.get(variantId)!;
      const credited = returnValue(toMinor(item.netTotal), item.quantity, item.returnedQuantity, quantity);
      value += credited;
      // Goods leave the stock at today's cost price; any difference is a stock gain or loss.
      stockValue += variant.cost === null ? credited : variant.cost * quantity;
      await changeStock(tx, {
        variantId,
        sku: item.sku,
        productName: item.productName,
        quantity: -quantity,
        type: "PURCHASE",
        reason: `${number}: returned to supplier (${purchase.number})`,
        actorId: actor.id,
        dedupeKey: `purchase-return:${number}:${variantId}`,
      });
      await tx.purchaseItem.update({ where: { id: item.id }, data: { returnedQuantity: { increment: quantity } } });
    }
    if (value <= 0) throw new ValidationError("These goods cost nothing, so there is nothing to return.");
    await tx.purchase.update({ where: { id: purchase.id }, data: { returnedAmount: { increment: fromMinor(value) } } });
    await postVouchers(tx, [
      {
        type: "PURCHASE_RETURN",
        number,
        date: input.date,
        amount: value,
        narration: input.note ?? `Goods returned to supplier from ${purchase.number}`,
        reference: purchase.number,
        partyId: purchase.partyId,
        purchaseId: purchase.id,
        sourceKey,
        createdById: actor.id,
        lines: [
          { account: "PAYABLE", debit: value, partyId: purchase.partyId },
          { account: "STOCK_ADJUSTMENT", debit: Math.max(stockValue - value, 0), credit: Math.max(value - stockValue, 0) },
          { account: "INVENTORY", credit: stockValue },
        ],
      },
    ]);
    await writeAudit(tx, actor, { action: "accounting.purchase-return", entityType: "Purchase", entityId: purchase.id, metadata: { number, value: fromMinor(value) } });
    return { number };
  });
}

/** Undo a purchase entered by mistake: stock, cost price, dues and its payments all go back. */
export async function voidPurchase(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = voidSchema.parse(raw);
  return withTransaction(db, async (tx) => {
    const purchase = await lockPurchase(tx, input.id);
    if (purchase.status === "VOID") return { changed: false };
    if (purchase.items.some((i) => i.returnedQuantity > 0)) throw new ConflictError("Goods from this purchase were already returned, so it cannot be voided.");

    const items = purchase.items.flatMap((i) => (i.variantId ? [{ ...i, variantId: i.variantId }] : []));
    const variants = await loadVariants(tx, items.map((i) => i.variantId));
    for (const item of inLockOrder(items)) {
      const variant = variants.get(item.variantId)!;
      try {
        await changeStock(tx, {
          variantId: item.variantId,
          sku: item.sku,
          productName: item.productName,
          quantity: -item.quantity,
          type: "PURCHASE",
          reason: `Purchase ${purchase.number} voided`,
          actorId: actor.id,
          dedupeKey: `purchase-void:${purchase.number}:${item.variantId}`,
        });
      } catch (error) {
        if (error instanceof InsufficientStockError) {
          throw new ConflictError(`Only ${error.available} of the ${item.quantity} × ${item.productName} are still in stock. Return those to the supplier instead of voiding.`);
        }
        throw error;
      }
      // Later purchases may have moved the average on; only an unchanged cost can be put back exactly.
      if (variant.cost === toMinor(item.costAfter)) await setCost(tx, variant, toMinorOrNull(item.costBefore));
    }
    await tx.purchase.update({ where: { id: purchase.id }, data: { status: "VOID" } });
    await voidDocument(tx, actor, { purchaseId: purchase.id }, input.reason);
    await writeAudit(tx, actor, { action: "accounting.purchase-void", entityType: "Purchase", entityId: purchase.id, metadata: { number: purchase.number, reason: input.reason } });
    return { changed: true };
  });
}

/**
 * Void a document's own voucher and the payments made only for it. A payment that also settled other
 * bills stays; its share of this one becomes an advance on the party's account.
 */
export async function voidDocument(tx: Tx, actor: Actor, link: { purchaseId: string } | { salesInvoiceId: string }, reason: string) {
  const own = await tx.voucher.findMany({ where: { ...link, status: "POSTED" }, select: { id: true } });
  const payments = await tx.voucher.findMany({
    where: { status: "POSTED", lines: { some: link } },
    include: { lines: { select: { id: true, purchaseId: true, salesInvoiceId: true, account: { select: { isMoney: true } } } } },
  });
  const isThis = (line: { purchaseId: string | null; salesInvoiceId: string | null }) =>
    "purchaseId" in link ? line.purchaseId === link.purchaseId : line.salesInvoiceId === link.salesInvoiceId;
  const only = payments.filter((v) => v.lines.every((line) => isThis(line) || line.account.isMoney));
  const shared = payments.filter((v) => !only.includes(v));
  await markVoid(tx, actor, [...own, ...only].map((v) => v.id), reason);
  await tx.voucherLine.updateMany({ where: { voucherId: { in: shared.map((v) => v.id) }, ...link }, data: { purchaseId: null, salesInvoiceId: null } });
}

// ─────────────────────────────────────────────────────────────────────────────
// Queries
// ─────────────────────────────────────────────────────────────────────────────

export type DocumentFilters = { q?: string; dueOnly?: boolean; from?: Date; to?: Date; page: number; pageSize: number };

/** Ids of documents with money still open (amounts live in the database, so this has to be SQL). */
export async function openDocumentIds(db: Db, table: "Purchase" | "SalesInvoice"): Promise<string[]> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM ${Prisma.raw(`"${table}"`)} WHERE "status" = 'POSTED' AND "total" - "returnedAmount" - "paidAmount" <> 0`;
  return rows.map((r) => r.id);
}

export async function listPurchases(db: Db, filters: DocumentFilters) {
  const q = filters.q?.trim();
  const contains = q ? { contains: q, mode: "insensitive" as const } : undefined;
  const where: Prisma.PurchaseWhereInput = {
    ...(filters.dueOnly ? { id: { in: await openDocumentIds(db, "Purchase") } } : {}),
    ...(filters.from || filters.to ? { date: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } } : {}),
    ...(contains ? { OR: [{ number: contains }, { supplierInvoiceNo: contains }, { party: { name: contains } }, { items: { some: { OR: [{ productName: contains }, { sku: contains }] } } }] } : {}),
  };
  const [rows, total, sums] = await Promise.all([
    db.purchase.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      include: { party: { select: { id: true, name: true } }, items: { select: { quantity: true } } },
    }),
    db.purchase.count({ where }),
    db.purchase.aggregate({ where: { AND: [where, { status: "POSTED" }] }, _sum: { total: true, returnedAmount: true, paidAmount: true } }),
  ]);
  return { rows, total, sums: sums._sum };
}

export async function getPurchase(db: Db, id: string) {
  return db.purchase.findUnique({
    where: { id },
    include: {
      party: true,
      createdBy: { select: { name: true } },
      items: { orderBy: { sortOrder: "asc" }, include: { variant: { select: { productId: true } } } },
      vouchers: { orderBy: { createdAt: "asc" } },
      payments: { orderBy: [{ voucher: { date: "asc" } }, { voucher: { createdAt: "asc" } }], include: { voucher: { include: { lines: { include: { account: { select: { name: true, isMoney: true } } } } } } } },
    },
  });
}
export type PurchaseDetail = NonNullable<Awaited<ReturnType<typeof getPurchase>>>;
