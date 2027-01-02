import { Download } from "lucide-react";
import Link from "next/link";
import { AccountingNotices, DueBadge, formatDay, ListTotals, textLink } from "@/components/admin/accounting/parts";
import { AdminPageHeader, EmptyRow, FilterBar, FilterField, filterInput, Table, Td, Th } from "@/components/admin/ui";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { ADMIN_PAGE_SIZE } from "@/lib/constants";
import { formatBDT, toMinor } from "@/lib/money";
import { buildQuery, firstParam, parsePositiveInt } from "@/lib/utils";
import { prisma } from "@/server/db";
import { listPurchases, purchaseAmounts } from "@/server/services/accounting/purchases";
import { dateFilter, openAccounting } from "../page-context";

export const metadata = { title: "Purchases" };
const PATH = "/admin/accounting/purchases";

export default async function PurchasesPage({ searchParams }: PageProps<"/admin/accounting/purchases">) {
  const { upToDate } = await openAccounting(PATH);
  const params = await searchParams;
  const q = firstParam(params.q);
  const due = firstParam(params.due) === "1";
  const page = parsePositiveInt(params.page, 1, 1000);
  const { rows, total, sums } = await listPurchases(prisma, { q, dueOnly: due, ...dateFilter(params), page, pageSize: ADMIN_PAGE_SIZE });
  const bought = toMinor(sums.total ?? 0) - toMinor(sums.returnedAmount ?? 0);
  const paid = toMinor(sums.paidAmount ?? 0);
  const filters = { q, due: due ? "1" : undefined, from: firstParam(params.from), to: firstParam(params.to) };

  return (
    <>
      <AdminPageHeader
        title="Purchases"
        description="Goods bought from suppliers. Saving one adds the goods to stock and updates their cost price."
        actions={
          <>
            <a href={`/admin/accounting/export/purchases${buildQuery(filters)}`} className={buttonClasses("outline", "sm")}>
              <Download className="h-4 w-4" /> Export CSV
            </a>
            <ButtonLink size="sm" href={`${PATH}/new`}>
              New purchase
            </ButtonLink>
          </>
        }
      />
      <AccountingNotices upToDate={upToDate} />
      <FilterBar action={PATH} resetHref={PATH}>
        <FilterField label="Search" htmlFor="q">
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Number, supplier, product" className={`${filterInput} w-60`} />
        </FilterField>
        <FilterField label="From" htmlFor="from">
          <input id="from" name="from" type="date" defaultValue={filters.from} className={filterInput} />
        </FilterField>
        <FilterField label="To" htmlFor="to">
          <input id="to" name="to" type="date" defaultValue={filters.to} className={filterInput} />
        </FilterField>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="due" value="1" defaultChecked={due} className="h-4 w-4 accent-gold-dark" /> Not settled
        </label>
      </FilterBar>
      <Table>
        <thead>
          <tr>
            <Th>Date</Th>
            <Th>Purchase</Th>
            <Th>Supplier</Th>
            <Th align="right">Units</Th>
            <Th align="right">Total</Th>
            <Th align="right">Due</Th>
            <Th>Status</Th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? <EmptyRow colSpan={7}>{total === 0 && !q && !due && !filters.from && !filters.to ? "No purchases yet." : "No purchases match these filters."}</EmptyRow> : null}
          {rows.map((purchase) => {
            const amounts = purchaseAmounts(purchase);
            const open = purchase.status === "VOID" ? 0 : amounts.due;
            return (
              <tr key={purchase.id} className={purchase.status === "VOID" ? "text-muted" : undefined}>
                <Td className="whitespace-nowrap">{formatDay(purchase.date)}</Td>
                <Td>
                  <Link href={`${PATH}/${purchase.id}`} className={textLink}>
                    {purchase.number}
                  </Link>
                  {purchase.supplierInvoiceNo ? <span className="block text-xs text-muted">Bill {purchase.supplierInvoiceNo}</span> : null}
                </Td>
                <Td>
                  <Link href={`/admin/accounting/parties/${purchase.party.id}`} className="hover:underline">
                    {purchase.party.name}
                  </Link>
                </Td>
                <Td align="right">{purchase.items.reduce((sum, i) => sum + i.quantity, 0)}</Td>
                <Td align="right">{formatBDT(amounts.total)}</Td>
                <Td align="right">{open ? formatBDT(open) : "–"}</Td>
                <Td>
                  <DueBadge status={purchase.status} due={amounts.due} paid={amounts.paidAmount} returned={amounts.returnedAmount} />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {total ? (
        <ListTotals
          items={[
            { label: "Purchases", value: total },
            { label: "Bought", value: formatBDT(bought) },
            { label: "Paid", value: formatBDT(paid) },
            { label: "Due", value: formatBDT(bought - paid) },
          ]}
        />
      ) : null}
      <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={total} basePath={PATH} searchParams={params} />
    </>
  );
}
