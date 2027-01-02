import Link from "next/link";
import { notFound } from "next/navigation";
import { DocumentVouchers, VoidNotice } from "@/components/admin/accounting/document-parts";
import { GoodsReturnForm, SettlementForm } from "@/components/admin/accounting/goods-forms";
import { AccountingNotices, DueBadge, formatDay, textLink } from "@/components/admin/accounting/parts";
import { VoidForm } from "@/components/admin/accounting/record-forms";
import { AdminPageHeader, DefinitionList, Panel, Table, Td, Th } from "@/components/admin/ui";
import { ButtonLink } from "@/components/ui/button";
import { formatBDT, toMinor } from "@/lib/money";
import { prisma } from "@/server/db";
import { getInvoice, invoiceAmounts } from "@/server/services/accounting/invoices";
import { formChoices } from "@/server/services/accounting/vouchers";
import { openAccounting, savedNumber } from "../../page-context";

export const metadata = { title: "Invoice" };

export default async function InvoicePage({ params, searchParams }: PageProps<"/admin/accounting/sales/[id]">) {
  const { id } = await params;
  const { upToDate, today } = await openAccounting(`/admin/accounting/sales/${id}`);
  const [invoice, { accounts }, query] = await Promise.all([getInvoice(prisma, id), formChoices(prisma), searchParams]);
  if (!invoice) notFound();

  const { total, paidAmount, returnedAmount, due } = invoiceAmounts(invoice);
  const posted = invoice.status === "POSTED";
  const printHref = `/print/accounting/invoices/${invoice.id}`;
  const returnable = invoice.items.filter((i) => i.quantity > i.returnedQuantity);
  const version = `${paidAmount}:${returnedAmount}`;

  return (
    <>
      <AdminPageHeader
        title={invoice.number}
        back={{ href: "/admin/accounting/sales", label: "Sales & invoices" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {formatDay(invoice.date)} ·{" "}
            {invoice.partyId ? (
              <Link href={`/admin/accounting/parties/${invoice.partyId}`} className={textLink}>
                {invoice.customerName}
              </Link>
            ) : (
              invoice.customerName
            )}
            <DueBadge status={invoice.status} due={due} paid={paidAmount} returned={returnedAmount} />
          </span>
        }
        actions={
          <ButtonLink size="sm" variant="outline" href={printHref} target="_blank">
            Print invoice
          </ButtonLink>
        }
      />
      <AccountingNotices upToDate={upToDate} saved={savedNumber(query)} printHref={savedNumber(query) === invoice.number ? printHref : undefined} />
      {posted ? null : <VoidNotice what="invoice" vouchers={invoice.vouchers} />}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Table>
            <thead>
              <tr>
                <Th>Item</Th>
                <Th align="right">Quantity</Th>
                <Th align="right">Price of one</Th>
                <Th align="right">Total</Th>
                <Th align="right">Cost of one</Th>
              </tr>
            </thead>
            <tbody>
              {invoice.items.map((item) => (
                <tr key={item.id}>
                  <Td>
                    {item.variant ? (
                      <Link href={`/admin/products/${item.variant.productId}`} className="font-medium hover:underline">
                        {item.description}
                      </Link>
                    ) : (
                      <span className="font-medium">{item.description}</span>
                    )}
                    {item.sku ? <span className="block text-xs text-muted">{item.sku}</span> : null}
                  </Td>
                  <Td align="right">
                    {item.quantity}
                    {item.returnedQuantity ? <span className="block text-xs text-muted">{item.returnedQuantity} returned</span> : null}
                  </Td>
                  <Td align="right">{formatBDT(toMinor(item.unitPrice))}</Td>
                  <Td align="right">{formatBDT(toMinor(item.lineTotal))}</Td>
                  <Td align="right" className="text-muted">
                    {item.unitCost === null ? "–" : formatBDT(toMinor(item.unitCost))}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <DocumentVouchers vouchers={invoice.vouchers} payments={invoice.payments} />
        </div>

        <div className="min-w-0 space-y-6">
          <Panel title="Amounts">
            <DefinitionList
              items={[
                { label: "Items", value: formatBDT(toMinor(invoice.subtotal)) },
                ...(toMinor(invoice.discount) ? [{ label: "Discount", value: formatBDT(-toMinor(invoice.discount)) }] : []),
                ...(toMinor(invoice.deliveryCharge) ? [{ label: "Delivery", value: formatBDT(toMinor(invoice.deliveryCharge)) }] : []),
                { label: "Total", value: <strong>{formatBDT(total)}</strong> },
                ...(returnedAmount ? [{ label: "Returned", value: formatBDT(-returnedAmount) }] : []),
                { label: "Received", value: formatBDT(paidAmount) },
                ...(posted ? [{ label: due < 0 ? "To give back" : "Due", value: <strong className={due > 0 ? "text-danger" : undefined}>{formatBDT(Math.abs(due))}</strong> }] : []),
                ...(invoice.customerPhone ? [{ label: "Phone", value: invoice.customerPhone }] : []),
                ...(invoice.customerAddress ? [{ label: "Address", value: invoice.customerAddress }] : []),
                ...(invoice.note ? [{ label: "Note", value: invoice.note }] : []),
                { label: "Entered by", value: invoice.createdBy?.name ?? "–" },
              ]}
            />
          </Panel>
          {posted && due !== 0 ? (
            <Panel title={due > 0 ? "Receive money" : "Give money back"}>
              <SettlementForm key={version} kind="invoice" id={invoice.id} due={due} accounts={accounts} today={today} />
            </Panel>
          ) : null}
          {posted && returnable.length ? (
            <Panel title="Take goods back" description="For goods the customer returns.">
              <GoodsReturnForm key={version} kind="invoice" id={invoice.id} items={returnable.map((i) => ({ id: i.id, label: i.description, left: i.quantity - i.returnedQuantity }))} today={today} />
            </Panel>
          ) : null}
          {posted && returnedAmount === 0 ? <VoidForm kind="invoice" id={invoice.id} /> : null}
        </div>
      </div>
    </>
  );
}
