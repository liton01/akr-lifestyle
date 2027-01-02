import type { Prisma, PrismaClient } from "@prisma/client";
import { amountDue } from "@/lib/accounting";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { allocateProportionally, formatBDT, fromMinor, toMinor } from "@/lib/money";
import type { Actor } from "@/lib/permissions";
import { goodsReturnSchema, invoiceSchema, settlementSchema, voidSchema } from "@/lib/validation/accounting";
import { writeAudit } from "@/server/audit";
import { withTransaction, type Db, type Tx } from "@/server/db";
import { assertPermission } from "@/server/services/authz";
import { changeStock } from "@/server/services/inventory";
import { nextNumber, postVouchers, requireMoneyAccount } from "./books";
import { inLockOrder, loadVariants, returnValue } from "./goods";
import { createParty, requireParty } from "./parties";
import { voidDocument } from "./purchases";

export const WALK_IN = "Walk-in customer";

/** Poisha amounts of a stored invoice. */
export function invoiceAmounts(i: { total: Prisma.Decimal; returnedAmount: Prisma.Decimal; paidAmount: Prisma.Decimal }) {
  const amounts = { total: toMinor(i.total), returnedAmount: toMinor(i.returnedAmount), paidAmount: toMinor(i.paidAmount) };
  return { ...amounts, due: amountDue(amounts) };
}

async function lockInvoice(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "SalesInvoice" WHERE "id" = ${id} FOR UPDATE`;
  const invoice = await tx.salesInvoice.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" }, include: { variant: { select: { productId: true } } } } } });
  if (!invoice) throw new NotFoundError("Invoice not found.");
  return invoice;
}

/** Keep the product's "sold" count right, as website orders do. */
async function countSold(tx: Tx, productId: string, quantity: number) {
  await tx.$executeRaw`UPDATE "Product" SET "soldCount" = GREATEST("soldCount" + ${quantity}, 0) WHERE "id" = ${productId}`;
}

/** Record a sale made outside the website. Products leave the stock and unpaid money becomes the customer's due. */
export async function createInvoice(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = invoiceSchema.parse(raw);
  const productIds = input.items.flatMap((i) => (i.variantId ? [i.variantId] : []));
  if (new Set(productIds).size !== productIds.length) throw new ValidationError("The same product is on two lines. Put it on one line.");

  const lineTotals = input.items.map((i) => i.quantity * i.unitPrice);
  const subtotal = lineTotals.reduce((a, b) => a + b, 0);
  const discount = input.discount ?? 0;
  const deliveryCharge = input.deliveryCharge ?? 0;
  const total = subtotal - discount + deliveryCharge;
  const paid = input.paidAmount ?? 0;
  if (discount > subtotal) throw new ValidationError("The discount is more than the items cost.", { discount: ["Too high."] });
  if (total <= 0) throw new ValidationError("The invoice total must be above zero.");
  if (paid > total) throw new ValidationError(`The total is only ${formatBDT(total)}.`, { paidAmount: [`At most ${formatBDT(total)}.`] });

  return withTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey}, 0))`;
    const existing = await tx.salesInvoice.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true, number: true } });
    if (existing) return { ...existing, duplicate: true };

    if (paid > 0) await requireMoneyAccount(tx, input.moneyAccountId ?? "");
    const party = input.partyId
      ? await requireParty(tx, input.partyId, "CUSTOMER")
      : input.customerPhone
        ? await createParty(tx, actor, { type: "CUSTOMER", name: input.customerName ?? "", phone: input.customerPhone, address: input.customerAddress })
        : null;
    if (!party && paid < total) {
      throw new ValidationError("Enter the customer's name and phone number, so the due can be collected later.", { customerPhone: ["Needed when money is due."] });
    }
    const customerName = input.customerName ?? party?.name ?? WALK_IN;
    const variants = await loadVariants(tx, productIds);
    const number = await nextNumber(tx, "INVOICE");
    const discountShares = allocateProportionally(discount, lineTotals);

    for (const item of inLockOrder(input.items)) {
      if (!item.variantId) continue;
      const variant = variants.get(item.variantId)!;
      await changeStock(tx, {
        variantId: variant.id,
        sku: variant.sku,
        productName: variant.productName,
        quantity: -item.quantity,
        type: "INVOICE_SALE",
        reason: `Invoice ${number} to ${customerName}`,
        actorId: actor.id,
        dedupeKey: `invoice:${number}:${variant.id}`,
      });
      await countSold(tx, variant.productId, item.quantity);
    }

    const invoice = await tx.salesInvoice.create({
      data: {
        number,
        idempotencyKey: input.idempotencyKey,
        date: input.date,
        partyId: party?.id ?? null,
        customerName,
        customerPhone: input.customerPhone ?? party?.phone ?? null,
        customerAddress: input.customerAddress ?? party?.address ?? null,
        subtotal: fromMinor(subtotal),
        discount: fromMinor(discount),
        deliveryCharge: fromMinor(deliveryCharge),
        total: fromMinor(total),
        note: input.note,
        createdById: actor.id,
        items: {
          create: input.items.map((item, index) => {
            const variant = item.variantId ? variants.get(item.variantId)! : null;
            return {
              ...(variant ? { variant: { connect: { id: variant.id } } } : {}),
              description: item.description,
              sku: variant?.sku ?? null,
              quantity: item.quantity,
              unitPrice: fromMinor(item.unitPrice),
              lineTotal: fromMinor(lineTotals[index]!),
              netTotal: fromMinor(lineTotals[index]! - discountShares[index]!),
              unitCost: variant?.cost === null || !variant ? null : fromMinor(variant.cost),
              sortOrder: index,
            };
          }),
        },
      },
    });

    const cost = input.items.reduce((sum, item) => sum + (item.variantId ? (variants.get(item.variantId)!.cost ?? 0) * item.quantity : 0), 0);
    const common = { date: input.date, partyId: party?.id ?? null, createdById: actor.id };
    await postVouchers(tx, [
      {
        ...common,
        type: "SALES",
        number,
        amount: total,
        narration: `Sold to ${customerName}`,
        salesInvoiceId: invoice.id,
        sourceKey: `invoice:${invoice.id}`,
        lines: [
          { account: "RECEIVABLE", debit: total, partyId: party?.id },
          { account: "SALES_DISCOUNT", debit: discount },
          { account: "SALES", credit: subtotal },
          { account: "DELIVERY_INCOME", credit: deliveryCharge },
          { account: "COGS", debit: cost },
          { account: "INVENTORY", credit: cost },
        ],
      },
      ...(paid > 0
        ? [
            {
              ...common,
              type: "RECEIPT" as const,
              narration: `Received from ${customerName} for ${number}`,
              lines: [
                { account: { id: input.moneyAccountId! }, debit: paid },
                { account: "RECEIVABLE" as const, credit: paid, partyId: party?.id, salesInvoiceId: invoice.id },
              ],
            },
          ]
        : []),
    ]);
    await writeAudit(tx, actor, { action: "accounting.invoice", entityType: "SalesInvoice", entityId: invoice.id, metadata: { number, customer: customerName, total: fromMinor(total) } });
    return { id: invoice.id, number, duplicate: false };
  });
}

/** Receive money for an invoice, or give money back when goods were returned after being paid for. */
export async function settleInvoice(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = settlementSchema.parse(raw);
  const sourceKey = `settle:${input.idempotencyKey}`;
  return withTransaction(db, async (tx) => {
    const invoice = await lockInvoice(tx, input.id);
    const existing = await tx.voucher.findUnique({ where: { sourceKey }, select: { number: true } });
    if (existing) return existing;
    if (invoice.status === "VOID") throw new ConflictError("This invoice is void.");
    const { due } = invoiceAmounts(invoice);
    if (due === 0) throw new ConflictError("This invoice is already settled.");
    const open = Math.abs(due);
    if (input.amount > open) throw new ValidationError(`Only ${formatBDT(open)} is open.`, { amount: [`At most ${formatBDT(open)}.`] });
    const money = await requireMoneyAccount(tx, input.moneyAccountId);
    const receiving = due > 0;
    const dues = { account: "RECEIVABLE" as const, partyId: invoice.partyId, salesInvoiceId: invoice.id };
    const [voucher] = await postVouchers(tx, [
      {
        type: receiving ? "RECEIPT" : "PAYMENT",
        date: input.date,
        narration: receiving ? `Received from ${invoice.customerName} for ${invoice.number}` : `Refund to ${invoice.customerName} for ${invoice.number}`,
        reference: input.reference,
        partyId: invoice.partyId,
        sourceKey,
        createdById: actor.id,
        lines: receiving
          ? [{ account: { id: money.id }, debit: input.amount }, { ...dues, credit: input.amount }]
          : [{ ...dues, debit: input.amount }, { account: { id: money.id }, credit: input.amount }],
      },
    ]);
    await writeAudit(tx, actor, { action: "accounting.invoice-payment", entityType: "SalesInvoice", entityId: invoice.id, metadata: { voucher: voucher!.number, amount: fromMinor(input.amount) } });
    return { number: voucher!.number };
  });
}

/** Take goods back from the customer. `restock` puts them back on sale; leave it off for damaged goods. */
export async function returnInvoice(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = goodsReturnSchema.parse(raw);
  const sourceKey = `invoice-return:${input.idempotencyKey}`;
  return withTransaction(db, async (tx) => {
    const invoice = await lockInvoice(tx, input.id);
    const existing = await tx.voucher.findUnique({ where: { sourceKey }, select: { number: true } });
    if (existing) return existing;
    if (invoice.status === "VOID") throw new ConflictError("This invoice is void.");

    const lines = input.items.map((line) => {
      const item = invoice.items.find((i) => i.id === line.itemId);
      if (!item) throw new ValidationError("An item does not belong to this invoice.");
      const left = item.quantity - item.returnedQuantity;
      if (line.quantity > left) throw new ValidationError(`At most ${left} of ${item.description} can come back.`);
      return { item, variantId: item.variantId, quantity: line.quantity };
    });
    if (new Set(lines.map((l) => l.item.id)).size !== lines.length) throw new ValidationError("Each item can be listed once.");

    const number = await nextNumber(tx, "SALES_RETURN");
    let value = 0;
    let cost = 0;
    for (const { item, variantId, quantity } of inLockOrder(lines)) {
      value += returnValue(toMinor(item.netTotal), item.quantity, item.returnedQuantity, quantity);
      await tx.salesInvoiceItem.update({ where: { id: item.id }, data: { returnedQuantity: { increment: quantity } } });
      if (!variantId) continue;
      if (item.variant) await countSold(tx, item.variant.productId, -quantity);
      if (!input.restock) continue;
      cost += item.unitCost ? toMinor(item.unitCost) * quantity : 0;
      await changeStock(tx, {
        variantId,
        sku: item.sku ?? "",
        productName: item.description,
        quantity,
        type: "INVOICE_SALE",
        reason: `${number}: returned by ${invoice.customerName} (${invoice.number})`,
        actorId: actor.id,
        dedupeKey: `invoice-return:${number}:${variantId}`,
      });
    }
    if (value <= 0) throw new ValidationError("These items were free, so there is nothing to return.");
    await tx.salesInvoice.update({ where: { id: invoice.id }, data: { returnedAmount: { increment: fromMinor(value) } } });
    await postVouchers(tx, [
      {
        type: "SALES_RETURN",
        number,
        date: input.date,
        amount: value,
        narration: input.note ?? `Goods returned by ${invoice.customerName} from ${invoice.number}`,
        reference: invoice.number,
        partyId: invoice.partyId,
        salesInvoiceId: invoice.id,
        sourceKey,
        createdById: actor.id,
        lines: [
          { account: "SALES_RETURNS", debit: value },
          { account: "RECEIVABLE", credit: value, partyId: invoice.partyId },
          { account: "INVENTORY", debit: cost },
          { account: "COGS", credit: cost },
        ],
      },
    ]);
    await writeAudit(tx, actor, { action: "accounting.invoice-return", entityType: "SalesInvoice", entityId: invoice.id, metadata: { number, value: fromMinor(value), restock: input.restock } });
    return { number };
  });
}

/** Undo an invoice entered by mistake: the stock comes back and its dues and payments are voided. */
export async function voidInvoice(db: PrismaClient, actor: Actor, raw: unknown) {
  assertPermission(actor, "accounting:manage");
  const input = voidSchema.parse(raw);
  return withTransaction(db, async (tx) => {
    const invoice = await lockInvoice(tx, input.id);
    if (invoice.status === "VOID") return { changed: false };
    if (invoice.items.some((i) => i.returnedQuantity > 0)) throw new ConflictError("Goods from this invoice were already returned, so it cannot be voided.");
    for (const item of inLockOrder(invoice.items)) {
      if (!item.variantId) continue;
      await changeStock(tx, {
        variantId: item.variantId,
        sku: item.sku ?? "",
        productName: item.description,
        quantity: item.quantity,
        type: "INVOICE_SALE",
        reason: `Invoice ${invoice.number} voided`,
        actorId: actor.id,
        dedupeKey: `invoice-void:${invoice.number}:${item.variantId}`,
      });
      if (item.variant) await countSold(tx, item.variant.productId, -item.quantity);
    }
    await tx.salesInvoice.update({ where: { id: invoice.id }, data: { status: "VOID" } });
    await voidDocument(tx, actor, { salesInvoiceId: invoice.id }, input.reason);
    await writeAudit(tx, actor, { action: "accounting.invoice-void", entityType: "SalesInvoice", entityId: invoice.id, metadata: { number: invoice.number, reason: input.reason } });
    return { changed: true };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Queries
// ─────────────────────────────────────────────────────────────────────────────

export type SalesFilters = { q?: string; source?: "website" | "invoice"; from?: Date; to?: Date; page: number; pageSize: number };

/** Every sale in the books: delivered website orders and staff invoices together. */
export async function listSales(db: Db, filters: SalesFilters) {
  const q = filters.q?.trim();
  const contains = q ? { contains: q, mode: "insensitive" as const } : undefined;
  const where: Prisma.VoucherWhereInput = {
    type: "SALES",
    ...(filters.source === "website" ? { orderId: { not: null } } : filters.source === "invoice" ? { salesInvoiceId: { not: null } } : {}),
    ...(filters.from || filters.to ? { date: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } } : {}),
    ...(contains
      ? {
          OR: [
            { number: contains },
            { order: { OR: [{ orderNumber: contains }, { customerName: contains }, { customerPhone: contains }] } },
            { salesInvoice: { OR: [{ customerName: contains }, { customerPhone: contains }] } },
          ],
        }
      : {}),
  };
  const [rows, total, sum] = await Promise.all([
    db.voucher.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }, { number: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      include: {
        order: { select: { id: true, orderNumber: true, customerName: true, customerPhone: true, total: true, paidAmount: true, refundedAmount: true, status: true } },
        salesInvoice: true,
      },
    }),
    db.voucher.count({ where }),
    db.voucher.aggregate({ where: { AND: [where, { status: "POSTED" }] }, _sum: { amount: true } }),
  ]);
  return { rows, total, amount: sum._sum.amount };
}

export async function getInvoice(db: Db, id: string) {
  return db.salesInvoice.findUnique({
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
export type InvoiceDetail = NonNullable<Awaited<ReturnType<typeof getInvoice>>>;
