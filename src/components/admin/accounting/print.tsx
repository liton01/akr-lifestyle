import type { ReactNode } from "react";
import { Letterhead } from "@/components/admin/print-documents";
import { amountInWords, VOUCHER_TYPE_LABELS } from "@/lib/accounting";
import { formatBDT, toMinor } from "@/lib/money";
import type { StoreSettings } from "@/lib/settings-schema";
import { invoiceAmounts, type InvoiceDetail } from "@/server/services/accounting/invoices";
import { purchaseAmounts, type PurchaseDetail } from "@/server/services/accounting/purchases";
import type { VoucherDetail } from "@/server/services/accounting/vouchers";
import { formatDay } from "./parts";

/** Printed vouchers, purchases and invoices. */

const head = "border-b border-ink text-left text-xs uppercase tracking-wider";
const caption = "text-xs font-semibold uppercase tracking-wider text-muted";

function VoidMark({ show }: { show: boolean }) {
  return show ? <p className="mt-4 border-2 border-danger py-1 text-center text-lg font-bold uppercase tracking-[0.4em] text-danger">Void</p> : null;
}

function Signatures({ labels }: { labels: string[] }) {
  return (
    <div className="mt-20 flex justify-between gap-8 text-center text-xs text-muted">
      {labels.map((label) => (
        <span key={label} className="w-40 border-t border-ink pt-1">
          {label}
        </span>
      ))}
    </div>
  );
}

function Totals({ rows, final }: { rows: [string, number][]; final: [string, number][] }) {
  return (
    <div className="ml-auto mt-4 w-64 space-y-1 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between">
          <span>{label}</span>
          <span>{formatBDT(value)}</span>
        </div>
      ))}
      {final.map(([label, value]) => (
        <div key={label} className="flex justify-between border-t border-ink pt-1 font-bold">
          <span>{label}</span>
          <span>{formatBDT(value)}</span>
        </div>
      ))}
    </div>
  );
}

function PartyBlock({ title, name, lines }: { title: string; name: string; lines: (string | null | undefined)[] }) {
  return (
    <div className="mt-6 text-sm leading-6">
      <p className={caption}>{title}</p>
      <p className="font-semibold">{name}</p>
      {lines.filter(Boolean).map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

export function VoucherDocument({ voucher, settings }: { voucher: VoucherDetail; settings: StoreSettings }) {
  const amount = toMinor(voucher.amount);
  return (
    <article className="text-ink">
      <Letterhead settings={settings} title={`${VOUCHER_TYPE_LABELS[voucher.type]} voucher`} number={voucher.number} date={formatDay(voucher.date)} />
      <VoidMark show={voucher.status === "VOID"} />
      <dl className="mt-6 grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
        {(
          [
            [voucher.party?.type === "SUPPLIER" ? "Supplier" : "Customer", voucher.party?.name],
            ["Description", voucher.narration],
            ["Reference", voucher.reference],
          ] as [string, string | null | undefined][]
        )
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <table className="mt-6 w-full text-sm">
        <thead>
          <tr className={head}>
            <th className="py-2">Account</th>
            <th className="py-2 text-right">Debit</th>
            <th className="py-2 text-right">Credit</th>
          </tr>
        </thead>
        <tbody>
          {voucher.lines.map((line) => (
            <tr key={line.id} className="border-b border-line">
              <td className="py-2">
                {line.account.name}
                <span className="block text-xs text-muted">{[line.party?.name, line.purchase?.number, line.salesInvoice?.number, line.memo].filter(Boolean).join(" · ")}</span>
              </td>
              <td className="py-2 text-right">{toMinor(line.debit) ? formatBDT(toMinor(line.debit)) : ""}</td>
              <td className="py-2 text-right">{toMinor(line.credit) ? formatBDT(toMinor(line.credit)) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 text-right text-lg font-bold">{formatBDT(amount)}</p>
      <p className="text-sm">
        <span className="text-muted">In words:</span> {amountInWords(amount)}
      </p>
      <Signatures labels={["Prepared by", voucher.type === "RECEIPT" ? "Paid by" : "Received by", "Approved by"]} />
    </article>
  );
}

function ItemsTable({ rows }: { rows: { id: string; name: string; detail: string | null; sku: string | null; price: number; quantity: number; total: number }[] }) {
  return (
    <table className="mt-6 w-full text-sm">
      <thead>
        <tr className={head}>
          <th className="py-2">Item</th>
          <th className="py-2">SKU</th>
          <th className="py-2 text-right">Unit price</th>
          <th className="py-2 text-right">Qty</th>
          <th className="py-2 text-right">Amount</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className="border-b border-line">
            <td className="py-2">
              {row.name}
              {row.detail ? <span className="block text-xs text-muted">{row.detail}</span> : null}
            </td>
            <td className="py-2 font-mono text-xs">{row.sku}</td>
            <td className="py-2 text-right">{formatBDT(row.price)}</td>
            <td className="py-2 text-right">{row.quantity}</td>
            <td className="py-2 text-right">{formatBDT(row.total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Lines under the total that only matter when there is something in them. */
const present = (rows: [string, number][]) => rows.filter(([, value]) => value !== 0);

function Foot({ total, note, children }: { total: number; note: string | null; children?: ReactNode }) {
  return (
    <div className="mt-6 space-y-2 text-sm">
      <p>
        <span className="text-muted">In words:</span> {amountInWords(total)}
      </p>
      {note ? (
        <p>
          <span className="text-muted">Note:</span> {note}
        </p>
      ) : null}
      {children}
    </div>
  );
}

export function StaffInvoiceDocument({ invoice, settings }: { invoice: InvoiceDetail; settings: StoreSettings }) {
  const { total, paidAmount, returnedAmount, due } = invoiceAmounts(invoice);
  return (
    <article className="text-ink">
      <Letterhead settings={settings} title="Invoice" number={invoice.number} date={formatDay(invoice.date)} />
      <VoidMark show={invoice.status === "VOID"} />
      <PartyBlock title="Bill to" name={invoice.customerName} lines={[invoice.customerPhone, invoice.customerAddress]} />
      <ItemsTable
        rows={invoice.items.map((i) => ({ id: i.id, name: i.description, detail: i.returnedQuantity ? `${i.returnedQuantity} returned` : null, sku: i.sku, price: toMinor(i.unitPrice), quantity: i.quantity, total: toMinor(i.lineTotal) }))}
      />
      <Totals
        rows={[["Subtotal", toMinor(invoice.subtotal)], ...present([["Discount", -toMinor(invoice.discount)], ["Delivery", toMinor(invoice.deliveryCharge)]])]}
        final={[["Total (BDT)", total], ...present([["Returned", -returnedAmount]]), ["Paid", paidAmount], [due < 0 ? "To give back" : "Due", Math.abs(due)]]}
      />
      <Foot total={total} note={invoice.note}>
        <p className="pt-4 text-center text-xs text-muted">Thank you for shopping with {settings.general.storeName}.</p>
      </Foot>
      <Signatures labels={["Customer's signature", "For the shop"]} />
    </article>
  );
}

export function PurchaseDocument({ purchase, settings }: { purchase: PurchaseDetail; settings: StoreSettings }) {
  const { total, paidAmount, returnedAmount, due } = purchaseAmounts(purchase);
  return (
    <article className="text-ink">
      <Letterhead settings={settings} title="Purchase" number={purchase.number} date={formatDay(purchase.date)} />
      <VoidMark show={purchase.status === "VOID"} />
      <PartyBlock title="Supplier" name={purchase.party.name} lines={[purchase.party.phone, purchase.party.address, purchase.supplierInvoiceNo ? `Bill no. ${purchase.supplierInvoiceNo}` : null]} />
      <ItemsTable
        rows={purchase.items.map((i) => ({
          id: i.id,
          name: i.productName,
          detail: [i.variantName, i.returnedQuantity ? `${i.returnedQuantity} returned` : null].filter(Boolean).join(" · ") || null,
          sku: i.sku,
          price: toMinor(i.unitCost),
          quantity: i.quantity,
          total: toMinor(i.lineTotal),
        }))}
      />
      <Totals
        rows={[["Subtotal", toMinor(purchase.subtotal)], ...present([["Discount", -toMinor(purchase.discount)], ["Transport and other cost", toMinor(purchase.otherCost)]])]}
        final={[["Total (BDT)", total], ...present([["Returned", -returnedAmount]]), ["Paid", paidAmount], [due < 0 ? "To get back" : "Due", Math.abs(due)]]}
      />
      <Foot total={total} note={purchase.note} />
      <Signatures labels={["Received by", "Approved by"]} />
    </article>
  );
}
