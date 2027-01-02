import type { VoucherType } from "@prisma/client";
import { Download } from "lucide-react";
import Link from "next/link";
import { AccountingNotices, formatDay, ListTotals, StatusBadge, textLink } from "@/components/admin/accounting/parts";
import { AdminPageHeader, EmptyRow, FilterBar, FilterField, filterInput, Table, Td, Th } from "@/components/admin/ui";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { MANUAL_VOUCHER_HINTS, MANUAL_VOUCHER_TYPES, VOUCHER_TYPE_LABELS, VOUCHER_TYPES } from "@/lib/accounting";
import { ADMIN_PAGE_SIZE } from "@/lib/constants";
import { formatBDT, toMinor } from "@/lib/money";
import { buildQuery, firstParam, parsePositiveInt } from "@/lib/utils";
import { prisma } from "@/server/db";
import { listVouchers } from "@/server/services/accounting/vouchers";
import { dateFilter, openAccounting } from "../page-context";

export const metadata = { title: "Vouchers" };
const PATH = "/admin/accounting/vouchers";

export default async function VouchersPage({ searchParams }: PageProps<"/admin/accounting/vouchers">) {
  const { upToDate } = await openAccounting(PATH);
  const params = await searchParams;
  const q = firstParam(params.q);
  const type = VOUCHER_TYPES.find((t) => t === firstParam(params.type)) as VoucherType | undefined;
  const wanted = firstParam(params.status);
  const status = wanted === "POSTED" || wanted === "VOID" ? wanted : undefined;
  const page = parsePositiveInt(params.page, 1, 1000);
  const { rows, total, amount } = await listVouchers(prisma, { q, types: type ? [type] : undefined, status, ...dateFilter(params), page, pageSize: ADMIN_PAGE_SIZE });
  const filters = { q, type, status, from: firstParam(params.from), to: firstParam(params.to) };

  return (
    <>
      <AdminPageHeader
        title="Vouchers"
        description="Every entry in the books. Purchases, invoices and website orders make their own; enter the rest here."
        actions={
          <a href={`/admin/accounting/export/vouchers${buildQuery(filters)}`} className={buttonClasses("outline", "sm")}>
            <Download className="h-4 w-4" /> Export CSV
          </a>
        }
      />
      <AccountingNotices upToDate={upToDate} />
      <ul className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {MANUAL_VOUCHER_TYPES.map((t) => (
          <li key={t} className="flex flex-col rounded-xl border border-line bg-white p-4 shadow-sm">
            <p className="text-sm text-muted">{MANUAL_VOUCHER_HINTS[t]}</p>
            <ButtonLink size="sm" href={`${PATH}/new?type=${t}`} className="mt-3 self-start">
              New {VOUCHER_TYPE_LABELS[t].toLowerCase()} voucher
            </ButtonLink>
          </li>
        ))}
      </ul>
      <FilterBar action={PATH} resetHref={PATH}>
        <FilterField label="Search" htmlFor="q">
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Number, description, name" className={`${filterInput} w-60`} />
        </FilterField>
        <FilterField label="Type" htmlFor="type">
          <select id="type" name="type" defaultValue={type ?? ""} className={filterInput}>
            <option value="">All types</option>
            {VOUCHER_TYPES.map((t) => (
              <option key={t} value={t}>
                {VOUCHER_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Status" htmlFor="status">
          <select id="status" name="status" defaultValue={status ?? ""} className={filterInput}>
            <option value="">All</option>
            <option value="POSTED">Posted</option>
            <option value="VOID">Void</option>
          </select>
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
            <Th>Voucher</Th>
            <Th>Details</Th>
            <Th>Debit</Th>
            <Th>Credit</Th>
            <Th align="right">Amount</Th>
            <Th>Status</Th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? <EmptyRow colSpan={7}>{q || type || status || filters.from || filters.to ? "No vouchers match these filters." : "No vouchers yet."}</EmptyRow> : null}
          {rows.map((voucher) => {
            const names = (side: "debit" | "credit") => [...new Set(voucher.lines.filter((l) => toMinor(l[side]) > 0).map((l) => l.account.name))].join(", ");
            return (
              <tr key={voucher.id} className={voucher.status === "VOID" ? "text-muted" : undefined}>
                <Td className="whitespace-nowrap">{formatDay(voucher.date)}</Td>
                <Td className="whitespace-nowrap">
                  <Link href={`${PATH}/${voucher.id}`} className={textLink}>
                    {voucher.number}
                  </Link>
                  <span className="block text-xs text-muted">{VOUCHER_TYPE_LABELS[voucher.type]}</span>
                </Td>
                <Td>
                  {voucher.narration ?? "–"}
                  {voucher.party ? <span className="block text-xs text-muted">{voucher.party.name}</span> : null}
                </Td>
                <Td className="text-xs">{names("debit")}</Td>
                <Td className="text-xs">{names("credit")}</Td>
                <Td align="right">{formatBDT(toMinor(voucher.amount))}</Td>
                <Td>
                  <StatusBadge status={voucher.status} />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {total ? (
        <ListTotals
          items={[
            { label: "Vouchers", value: total },
            { label: "Posted amount", value: formatBDT(toMinor(amount ?? 0)) },
          ]}
        />
      ) : null}
      <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={total} basePath={PATH} searchParams={params} />
    </>
  );
}
