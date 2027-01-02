import type { PrismaClient, RefundMethod } from "@prisma/client";
import type { SystemAccount } from "@/lib/accounting";
import { toMinor } from "@/lib/money";
import { withTransaction, type Db, type Tx } from "@/server/db";
import { accountingDayOf, postVouchers, type Posting } from "./books";

/**
 * Website orders in the books
 * ───────────────────────────
 * Nobody types these in. Each accounting page first adds whatever happened in the store since the
 * last visit, so orders never depend on accounting, and orders from before this feature are included.
 *
 * • Delivered order   → sale: customer dues (or the advance already paid) against sales, discounts and
 *                       delivery charge, and the goods move from stock to cost of goods sold.
 * • Payment received  → cash (cash on delivery) or the gateway account; an advance until delivery.
 * • Refund            → money out. Before delivery it returns the advance, afterwards it reduces sales.
 * • Return received   → restocked goods go back into stock at the cost they were sold at.
 * • Returned, unpaid  → the amount the customer no longer owes is taken off sales.
 *
 * Every event has its own sourceKey, which is unique, so it can never be posted twice.
 */

type EventKind = "sale" | "payment" | "refund" | "return" | "unpaid";
type PendingEvent = { kind: EventKind; id: string };

const BATCH = 400;
const MAX_BATCHES = 10;

const REFUND_ACCOUNT: Record<RefundMethod, SystemAccount> = {
  CASH: "CASH",
  BKASH: "BKASH",
  NAGAD: "NAGAD",
  ROCKET: "ROCKET",
  BANK_TRANSFER: "BANK",
  GATEWAY: "GATEWAY",
  OTHER: "CASH",
};

async function pendingEvents(db: Db, limit: number): Promise<PendingEvent[]> {
  return db.$queryRaw<PendingEvent[]>`
    SELECT e."kind", e."id" FROM (
      SELECT 'sale' AS "kind", o."id", 'order:' || o."id" || ':sale' AS "key", o."deliveredAt" AS "at"
      FROM "Order" o
      WHERE o."deliveredAt" IS NOT NULL AND o."subtotal" + o."deliveryFee" > 0
      UNION ALL
      SELECT 'payment', p."id", 'payment:' || p."id", COALESCE(p."verifiedAt", p."createdAt")
      FROM "Payment" p
      WHERE p."status" = 'SUCCEEDED' AND p."amount" > 0
      UNION ALL
      SELECT 'refund', r."id", 'refund:' || r."id", r."createdAt"
      FROM "Refund" r
      WHERE r."status" = 'COMPLETED' AND r."amount" > 0
      UNION ALL
      SELECT 'return', rr."id", 'return:' || rr."id", rr."restockedAt"
      FROM "ReturnRequest" rr
      WHERE rr."restockedAt" IS NOT NULL AND EXISTS (
        SELECT 1 FROM "ReturnItem" ri JOIN "OrderItem" oi ON oi."id" = ri."orderItemId"
        WHERE ri."returnRequestId" = rr."id" AND ri."restock" AND oi."variantId" IS NOT NULL AND oi."costPriceSnapshot" > 0)
      UNION ALL
      SELECT 'unpaid', o."id", 'order:' || o."id" || ':unpaid-return', o."updatedAt"
      FROM "Order" o
      WHERE o."status" = 'RETURNED' AND o."deliveredAt" IS NOT NULL AND o."paidAmount" = 0 AND o."total" > 0
    ) e
    WHERE NOT EXISTS (SELECT 1 FROM "Voucher" v WHERE v."sourceKey" = e."key")
    ORDER BY e."at"
    LIMIT ${limit}`;
}

/** Sum of the money that came in, or went back, before the order was delivered. */
function beforeDelivery(rows: { amount: { toFixed(dp: number): string }; at: Date }[], deliveredAt: Date): number {
  return rows.filter((r) => r.at < deliveredAt).reduce((sum, r) => sum + toMinor(r.amount), 0);
}

async function buildPostings(tx: Tx, events: PendingEvent[], timeZone: string): Promise<Posting[]> {
  const ids = (kind: EventKind) => events.filter((e) => e.kind === kind).map((e) => e.id);
  const day = (at: Date) => accountingDayOf(at, timeZone);
  const orderRef = { select: { id: true, orderNumber: true, customerName: true, deliveredAt: true } };
  const [sales, payments, refunds, returns, unpaid] = await Promise.all([
    tx.order.findMany({
      where: { id: { in: ids("sale") } },
      include: {
        items: { select: { quantity: true, costPriceSnapshot: true } },
        payments: { where: { status: "SUCCEEDED" }, select: { amount: true, verifiedAt: true, createdAt: true } },
        refunds: { where: { status: "COMPLETED" }, select: { amount: true, createdAt: true } },
      },
    }),
    tx.payment.findMany({ where: { id: { in: ids("payment") } }, include: { order: orderRef } }),
    tx.refund.findMany({ where: { id: { in: ids("refund") } }, include: { order: orderRef } }),
    tx.returnRequest.findMany({
      where: { id: { in: ids("return") } },
      include: { order: orderRef, items: { include: { orderItem: { select: { variantId: true, costPriceSnapshot: true } } } } },
    }),
    tx.order.findMany({ where: { id: { in: ids("unpaid") } }, include: { returnRequests: { where: { restockedAt: { not: null } }, select: { restockedAt: true } } } }),
  ]);

  const dated: { at: Date; posting: Posting }[] = [];
  const add = (at: Date, posting: Omit<Posting, "date">) => dated.push({ at, posting: { ...posting, date: day(at) } });

  for (const order of sales) {
    const at = order.deliveredAt!;
    const total = toMinor(order.total);
    const subtotal = toMinor(order.subtotal);
    const delivery = toMinor(order.deliveryFee);
    const paid = beforeDelivery(order.payments.map((p) => ({ amount: p.amount, at: p.verifiedAt ?? p.createdAt })), at);
    const refunded = Math.min(beforeDelivery(order.refunds.map((r) => ({ amount: r.amount, at: r.createdAt })), at), paid, total);
    const advance = Math.min(paid - refunded, total - refunded);
    const cost = order.items.reduce((sum, item) => sum + (item.costPriceSnapshot ? toMinor(item.costPriceSnapshot) * item.quantity : 0), 0);
    add(at, {
      type: "SALES",
      amount: total || subtotal + delivery,
      narration: `Website order ${order.orderNumber} delivered to ${order.customerName}`,
      reference: order.orderNumber,
      orderId: order.id,
      sourceKey: `order:${order.id}:sale`,
      lines: [
        { account: "ADVANCE", debit: advance },
        { account: "RECEIVABLE", debit: total - refunded - advance },
        { account: "SALES_RETURNS", debit: refunded },
        { account: "SALES_DISCOUNT", debit: subtotal + delivery - total },
        { account: "SALES", credit: subtotal },
        { account: "DELIVERY_INCOME", credit: delivery },
        { account: "COGS", debit: cost },
        { account: "INVENTORY", credit: cost },
      ],
    });
  }

  for (const payment of payments) {
    const at = payment.verifiedAt ?? payment.createdAt;
    const amount = toMinor(payment.amount);
    const delivered = payment.order.deliveredAt;
    add(at, {
      type: "RECEIPT",
      narration: `${payment.method === "COD" ? "Cash on delivery" : "Online payment"} for order ${payment.order.orderNumber} (${payment.order.customerName})`,
      reference: payment.bankTransactionId ?? payment.transactionId,
      orderId: payment.orderId,
      sourceKey: `payment:${payment.id}`,
      lines: [
        { account: payment.method === "COD" ? "CASH" : "GATEWAY", debit: amount },
        { account: delivered && at >= delivered ? "RECEIVABLE" : "ADVANCE", credit: amount },
      ],
    });
  }

  for (const refund of refunds) {
    const amount = toMinor(refund.amount);
    const delivered = refund.order.deliveredAt;
    add(refund.createdAt, {
      type: "PAYMENT",
      narration: `Refund for order ${refund.order.orderNumber} (${refund.order.customerName}): ${refund.reason}`.slice(0, 500),
      reference: refund.reference,
      orderId: refund.orderId,
      sourceKey: `refund:${refund.id}`,
      lines: [
        { account: delivered && refund.createdAt >= delivered ? "SALES_RETURNS" : "ADVANCE", debit: amount },
        { account: REFUND_ACCOUNT[refund.method], credit: amount },
      ],
    });
  }

  for (const request of returns) {
    const cost = request.items.reduce(
      (sum, item) => sum + (item.restock && item.orderItem.variantId && item.orderItem.costPriceSnapshot ? toMinor(item.orderItem.costPriceSnapshot) * item.quantity : 0),
      0,
    );
    add(request.restockedAt!, {
      type: "SALES_RETURN",
      narration: `Goods from return ${request.returnNumber} (order ${request.order.orderNumber}) back in stock, at cost`,
      reference: request.returnNumber,
      orderId: request.orderId,
      sourceKey: `return:${request.id}`,
      lines: [
        { account: "INVENTORY", debit: cost },
        { account: "COGS", credit: cost },
      ],
    });
  }

  for (const order of unpaid) {
    const total = toMinor(order.total);
    const at = order.returnRequests.reduce((latest, r) => (r.restockedAt! > latest ? r.restockedAt! : latest), order.deliveredAt!);
    add(at, {
      type: "SALES_RETURN",
      narration: `Order ${order.orderNumber} was returned without being paid (${order.customerName})`,
      reference: order.orderNumber,
      orderId: order.id,
      sourceKey: `order:${order.id}:unpaid-return`,
      lines: [
        { account: "SALES_RETURNS", debit: total },
        { account: "RECEIVABLE", credit: total },
      ],
    });
  }

  return dated.sort((a, b) => a.at.getTime() - b.at.getTime()).map((d) => d.posting);
}

/** Add everything that happened in the store since the last time. Returns how many vouchers were added. */
export async function syncStoreVouchers(db: PrismaClient, timeZone: string): Promise<number> {
  let added = 0;
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    // Most visits have nothing new, so look first and only then take the lock.
    if ((await pendingEvents(db, 1)).length === 0) break;
    added += await withTransaction(db, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('accounting:store-sync', 0))`;
      const events = await pendingEvents(tx, BATCH);
      await postVouchers(tx, await buildPostings(tx, events, timeZone));
      return events.length;
    });
  }
  return added;
}
