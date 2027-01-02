import Link from "next/link";
import { notFound } from "next/navigation";
import { AccountingNotices, formatDay, StatusBadge, textLink } from "@/components/admin/accounting/parts";
import { VoidForm } from "@/components/admin/accounting/record-forms";
import { AdminPageHeader, DefinitionList, Panel, Table, Td, Th } from "@/components/admin/ui";
import { ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { MANUAL_VOUCHER_TYPES, VOUCHER_TYPE_LABELS } from "@/lib/accounting";
import { formatBDT, toMinor } from "@/lib/money";
import { prisma } from "@/server/db";
import { getVoucher, voidBlockedReason } from "@/server/services/accounting/vouchers";
import { openAccounting, savedNumber } from "../../page-context";

export const metadata = { title: "Voucher" };

export default async function VoucherPage({ params, searchParams }: PageProps<"/admin/accounting/vouchers/[id]">) {
  const { id } = await params;
  const { upToDate, timeZone } = await openAccounting(`/admin/accounting/vouchers/${id}`);
  const [voucher, query] = await Promise.all([getVoucher(prisma, id), searchParams]);
  if (!voucher) notFound();

  const printHref = `/print/accounting/vouchers/${voucher.id}`;
  const blocked = voidBlockedReason(voucher);
  const manual = MANUAL_VOUCHER_TYPES.some((t) => t === voucher.type) && !voucher.orderId;
  const debit = voucher.lines.reduce((sum, l) => sum + toMinor(l.debit), 0);
  const belongsTo = voucher.order
    ? { href: `/admin/orders/${voucher.order.id}`, label: `Order ${voucher.order.orderNumber}` }
    : voucher.purchase
      ? { href: `/admin/accounting/purchases/${voucher.purchase.id}`, label: voucher.purchase.number }
      : voucher.salesInvoice
        ? { href: `/admin/accounting/sales/${voucher.salesInvoice.id}`, label: voucher.salesInvoice.number }
        : null;

  return (
    <>
      <AdminPageHeader
        title={voucher.number}
        back={{ href: "/admin/accounting/vouchers", label: "Vouchers" }}
        description={
          <span className="flex items-center gap-2">
            {VOUCHER_TYPE_LABELS[voucher.type]} voucher · {formatDay(voucher.date)} <StatusBadge status={voucher.status} />
          </span>
        }
        actions={
          <>
            {manual ? (
              <ButtonLink size="sm" variant="outline" href={`/admin/accounting/vouchers/new?copy=${voucher.id}`}>
                Copy to a new voucher
              </ButtonLink>
            ) : null}
            <ButtonLink size="sm" variant="outline" href={printHref} target="_blank">
              Print
            </ButtonLink>
          </>
        }
      />
      <AccountingNotices upToDate={upToDate} saved={savedNumber(query)} printHref={printHref} />
      {voucher.status === "VOID" ? (
        <Alert tone="warning" className="mb-4" title="This voucher is void and counts nowhere">
          {[voucher.voidReason, voucher.voidedBy?.name, voucher.voidedAt?.toLocaleDateString("en-GB", { dateStyle: "medium", timeZone })].filter(Boolean).join(" · ")}
        </Alert>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Table className="min-w-0">
          <thead>
            <tr>
              <Th>Account</Th>
              <Th align="right">Debit</Th>
              <Th align="right">Credit</Th>
            </tr>
          </thead>
          <tbody>
            {voucher.lines.map((line) => (
              <tr key={line.id}>
                <Td>
                  <Link href={`/admin/accounting/ledger?account=${line.account.id}`} className="font-medium hover:underline">
                    {line.account.name}
                  </Link>
                  <span className="flex flex-wrap gap-x-2 text-xs text-muted">
                    {line.party ? (
                      <Link href={`/admin/accounting/parties/${line.party.id}`} className="hover:underline">
                        {line.party.name}
                      </Link>
                    ) : null}
                    {line.purchase ? (
                      <Link href={`/admin/accounting/purchases/${line.purchase.id}`} className="hover:underline">
                        for {line.purchase.number}
                      </Link>
                    ) : null}
                    {line.salesInvoice ? (
                      <Link href={`/admin/accounting/sales/${line.salesInvoice.id}`} className="hover:underline">
                        for {line.salesInvoice.number}
                      </Link>
                    ) : null}
                    {line.memo ? <span>{line.memo}</span> : null}
                  </span>
                </Td>
                <Td align="right">{toMinor(line.debit) ? formatBDT(toMinor(line.debit)) : ""}</Td>
                <Td align="right">{toMinor(line.credit) ? formatBDT(toMinor(line.credit)) : ""}</Td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-ivory/60 font-semibold">
              <Td>Total</Td>
              <Td align="right">{formatBDT(debit)}</Td>
              <Td align="right">{formatBDT(debit)}</Td>
            </tr>
          </tfoot>
        </Table>

        <div className="min-w-0 space-y-6">
          <Panel title="Details">
            <DefinitionList
              items={[
                { label: "Amount", value: <strong>{formatBDT(toMinor(voucher.amount))}</strong> },
                ...(voucher.narration ? [{ label: "Description", value: voucher.narration }] : []),
                ...(voucher.reference ? [{ label: "Reference", value: voucher.reference }] : []),
                ...(voucher.party
                  ? [
                      {
                        label: voucher.party.type === "SUPPLIER" ? "Supplier" : "Customer",
                        value: (
                          <Link href={`/admin/accounting/parties/${voucher.party.id}`} className={textLink}>
                            {voucher.party.name}
                          </Link>
                        ),
                      },
                    ]
                  : []),
                ...(belongsTo
                  ? [
                      {
                        label: "Belongs to",
                        value: (
                          <Link href={belongsTo.href} className={textLink}>
                            {belongsTo.label}
                          </Link>
                        ),
                      },
                    ]
                  : []),
                { label: "Entered by", value: voucher.createdBy?.name ?? (voucher.orderId ? "The website" : "–") },
              ]}
            />
          </Panel>
          {voucher.status === "VOID" ? null : blocked ? <p className="px-1 text-sm text-muted">{blocked}</p> : <VoidForm kind="voucher" id={voucher.id} />}
        </div>
      </div>
    </>
  );
}
