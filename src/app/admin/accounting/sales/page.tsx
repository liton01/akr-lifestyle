import { Download } from "lucide-react";
import Link from "next/link";
import { AccountingNotices, DueBadge, formatDay, ListTotals, Tabs, textLink } from "@/components/admin/accounting/parts";
import { AdminPageHeader, EmptyRow, FilterBar, FilterField, filterInput, Table, Td, Th } from "@/components/admin/ui";
import { Badge } from "@/components/ui/feedback";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { ADMIN_PAGE_SIZE } from "@/lib/constants";
import { formatBDT, toMinor } from "@/lib/money";
import { buildQuery, firstParam, parsePositiveInt } from "@/lib/utils";
import { prisma } from "@/server/db";
import { invoiceAmounts, listSales } from "@/server/services/accounting/invoices";
import { dateFilter, openAccounting } from "../page-context";

export const metadata = { title: "Sales and invoices" };
const PATH = "/admin/accounting/sales";

export default async function SalesPage({ searchParams }: PageProps<"/admin/accounting/sales">) {
  const { upToDate } = await openAccounting(PATH);
  const params = await searchParams;
  const q = firstParam(params.q);
  const wanted = firstParam(params.source);
  const source = wanted === "website" || wanted === "invoice" ? wanted : undefined;
  const page = parsePositiveInt(params.page, 1, 1000);
  const { rows, total, amount } = await listSales(prisma, { q, source, ...dateFilter(params), page, pageSize: ADMIN_PAGE_SIZE });
  const filters = { q, source, from: firstParam(params.from), to: firstParam(params.to) };
  const tab = (value: typeof source, label: string) => ({ href: `${PATH}${buildQuery({ ...filters, source: value })}`, label, active: source === value });

  return (
    <>
      <AdminPageHeader
        title="Sales & invoices"
        description="Website orders appear here once they are delivered. Write an invoice for a sale in the shop, by phone or on Facebook."
        actions={
          <>
            <a href={`/admin/accounting/export/sales${buildQuery(filters)}`} className={buttonClasses("outline", "sm")}>
              <Download className="h-4 w-4" /> Export CSV
            </a>
            <ButtonLink size="sm" href={`${PATH}/new`}>
              New invoice
            </ButtonLink>
          </>
        }
      />
      <AccountingNotices upToDate={upToDate} />
      <Tabs label="Kind of sale" items={[tab(undefined, "All sales"), tab("invoice", "Your invoices"), tab("website", "Website orders")]} />
      <FilterBar action={PATH} resetHref={PATH}>
        {source ? <input type="hidden" name="source" value={source} /> : null}
        <FilterField label="Search" htmlFor="q">
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Number, name or phone" className={`${filterInput} w-60`} />
        </FilterField>
        <FilterField label="From" htmlFor="from">
          <input id="from" name="from" type="date" defaultValue={filters.from} className={filterInput} />
        </FilterField>
        <FilterField label="To" htmlFor="to">
          <input id="to" name="to" type="date" defaultValue={filters.to} className={filterInput} />
        </FilterField>
      </FilterBar>
      <Table>
        <thead>
          <tr>
            <Th>Date</Th>
            <Th>Sale</Th>
            <Th>Customer</Th>
            <Th align="right">Total</Th>
            <Th align="right">Due</Th>
            <Th>Status</Th>
            <Th>Invoice</Th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? <EmptyRow colSpan={7}>{q || filters.from || filters.to ? "No sales match these filters." : "No sales yet."}</EmptyRow> : null}
          {rows.map((sale) => {
            const { order, salesInvoice } = sale;
            const amounts = salesInvoice ? invoiceAmounts(salesInvoice) : null;
            // A website order is paid in one go: on delivery, or online before it.
            const orderDue = order && order.status === "DELIVERED" && toMinor(order.paidAmount) === 0 ? toMinor(order.total) : 0;
            const due = sale.status === "VOID" ? 0 : (amounts?.due ?? orderDue);
            return (
              <tr key={sale.id} className={sale.status === "VOID" ? "text-muted" : undefined}>
                <Td className="whitespace-nowrap">{formatDay(sale.date)}</Td>
                <Td>
                  <Link href={salesInvoice ? `${PATH}/${salesInvoice.id}` : `/admin/accounting/vouchers/${sale.id}`} className={textLink}>
                    {sale.number}
                  </Link>
                  {order ? (
                    <Link href={`/admin/orders/${order.id}`} className="block text-xs text-muted hover:underline">
                      Order {order.orderNumber}
                    </Link>
                  ) : null}
                </Td>
                <Td>
                  {order?.customerName ?? salesInvoice?.customerName}
                  <span className="block text-xs text-muted">{order?.customerPhone ?? salesInvoice?.customerPhone}</span>
                </Td>
                <Td align="right">{formatBDT(toMinor(sale.amount))}</Td>
                <Td align="right">{due ? formatBDT(due) : "–"}</Td>
                <Td>
                  {amounts ? (
                    <DueBadge status={sale.status} due={amounts.due} paid={amounts.paidAmount} returned={amounts.returnedAmount} />
                  ) : order?.status === "RETURNED" ? (
                    <Badge tone="neutral">Returned</Badge>
                  ) : (
                    <DueBadge status={sale.status} due={orderDue} paid={toMinor(order?.paidAmount ?? 0)} />
                  )}
                </Td>
                <Td>
                  <Link href={salesInvoice ? `/print/accounting/invoices/${salesInvoice.id}` : `/print/orders/${order?.id}/invoice`} target="_blank" className="text-sm hover:underline">
                    Print
                  </Link>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {total ? (
        <ListTotals
          items={[
            { label: "Sales", value: total },
            { label: "Total, before returns", value: formatBDT(toMinor(amount ?? 0)) },
          ]}
        />
      ) : null}
      <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={total} basePath={PATH} searchParams={params} />
    </>
  );
}
