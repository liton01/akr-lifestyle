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
import { getPurchase, purchaseAmounts } from "@/server/services/accounting/purchases";
import { formChoices } from "@/server/services/accounting/vouchers";
import { openAccounting, savedNumber } from "../../page-context";

export const metadata = { title: "Purchase" };

export default async function PurchasePage({ params, searchParams }: PageProps<"/admin/accounting/purchases/[id]">) {
  const { id } = await params;
  const { upToDate, today } = await openAccounting(`/admin/accounting/purchases/${id}`);
  const [purchase, { accounts }, query] = await Promise.all([getPurchase(prisma, id), formChoices(prisma), searchParams]);
  if (!purchase) notFound();

  const { total, paidAmount, returnedAmount, due } = purchaseAmounts(purchase);
  const posted = purchase.status === "POSTED";
  const printHref = `/print/accounting/purchases/${purchase.id}`;
  const returnable = purchase.items.filter((i) => i.variantId && i.quantity > i.returnedQuantity);
  // The forms start afresh after each saved payment or return.
  const version = `${paidAmount}:${returnedAmount}`;

  return (
    <>
      <AdminPageHeader
        title={purchase.number}
        back={{ href: "/admin/accounting/purchases", label: "Purchases" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {formatDay(purchase.date)} ·{" "}
            <Link href={`/admin/accounting/parties/${purchase.partyId}`} className={textLink}>
              {purchase.party.name}
            </Link>
            <DueBadge status={purchase.status} due={due} paid={paidAmount} returned={returnedAmount} />
          </span>
        }
        actions={
          <ButtonLink size="sm" variant="outline" href={printHref} target="_blank">
            Print
          </ButtonLink>
        }
      />
      <AccountingNotices upToDate={upToDate} saved={savedNumber(query)} />
      {posted ? null : <VoidNotice what="purchase" vouchers={purchase.vouchers} />}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Table>
            <thead>
              <tr>
                <Th>Product</Th>
                <Th align="right">Quantity</Th>
                <Th align="right">Cost of one</Th>
                <Th align="right">Total</Th>
                <Th align="right">New cost price</Th>
              </tr>
            </thead>
            <tbody>
              {purchase.items.map((item) => (
                <tr key={item.id}>
                  <Td>
                    {item.variant ? (
                      <Link href={`/admin/products/${item.variant.productId}`} className="font-medium hover:underline">
                        {item.productName}
                      </Link>
                    ) : (
                      <span className="font-medium">{item.productName}</span>
                    )}
                    <span className="block text-xs text-muted">{[item.variantName, item.sku].filter(Boolean).join(" · ")}</span>
                  </Td>
                  <Td align="right">
                    {item.quantity}
                    {item.returnedQuantity ? <span className="block text-xs text-muted">{item.returnedQuantity} returned</span> : null}
                  </Td>
                  <Td align="right">{formatBDT(toMinor(item.unitCost))}</Td>
                  <Td align="right">{formatBDT(toMinor(item.lineTotal))}</Td>
                  <Td align="right">
                    {formatBDT(toMinor(item.costAfter))}
                    {item.costBefore === null ? null : <span className="block text-xs text-muted">was {formatBDT(toMinor(item.costBefore))}</span>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <DocumentVouchers vouchers={purchase.vouchers} payments={purchase.payments} />
        </div>

        <div className="min-w-0 space-y-6">
          <Panel title="Amounts">
            <DefinitionList
              items={[
                { label: "Goods", value: formatBDT(toMinor(purchase.subtotal)) },
                ...(toMinor(purchase.discount) ? [{ label: "Discount", value: formatBDT(-toMinor(purchase.discount)) }] : []),
                ...(toMinor(purchase.otherCost) ? [{ label: "Transport and other cost", value: formatBDT(toMinor(purchase.otherCost)) }] : []),
                { label: "Total", value: <strong>{formatBDT(total)}</strong> },
                ...(returnedAmount ? [{ label: "Returned", value: formatBDT(-returnedAmount) }] : []),
                { label: "Paid", value: formatBDT(paidAmount) },
                ...(posted ? [{ label: due < 0 ? "Supplier has to pay back" : "Due", value: <strong className={due > 0 ? "text-danger" : undefined}>{formatBDT(Math.abs(due))}</strong> }] : []),
                ...(purchase.supplierInvoiceNo ? [{ label: "Supplier's bill", value: purchase.supplierInvoiceNo }] : []),
                ...(purchase.note ? [{ label: "Note", value: purchase.note }] : []),
                { label: "Entered by", value: purchase.createdBy?.name ?? "–" },
              ]}
            />
          </Panel>
          {posted && due !== 0 ? (
            <Panel title={due > 0 ? "Pay the supplier" : "Receive money back"}>
              <SettlementForm key={version} kind="purchase" id={purchase.id} due={due} accounts={accounts} today={today} />
            </Panel>
          ) : null}
          {posted && returnable.length ? (
            <Panel title="Return goods to the supplier" description="They leave your stock, and you owe the supplier that much less.">
              <GoodsReturnForm
                key={version}
                kind="purchase"
                id={purchase.id}
                items={returnable.map((i) => ({ id: i.id, label: [i.productName, i.variantName].filter(Boolean).join(", "), left: i.quantity - i.returnedQuantity }))}
                today={today}
              />
            </Panel>
          ) : null}
          {posted && returnedAmount === 0 ? <VoidForm kind="purchase" id={purchase.id} /> : null}
        </div>
      </div>
    </>
  );
}
