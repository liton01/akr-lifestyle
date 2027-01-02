import Link from "next/link";
import { AccountingNotices, Amount, formatDay, StatusBadge, textLink } from "@/components/admin/accounting/parts";
import { PeriodFilter } from "@/components/admin/period-filter";
import { AdminPageHeader, DefinitionList, EmptyRow, Panel, StatCard, Table, Td, Th } from "@/components/admin/ui";
import { ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { VOUCHER_TYPE_LABELS } from "@/lib/accounting";
import { formatBDT, toMinor } from "@/lib/money";
import { prisma } from "@/server/db";
import { openingBalances, stockCheck } from "@/server/services/accounting/accounts";
import { accountingOverview } from "@/server/services/accounting/reports";
import { accountingPeriod, openAccounting } from "./page-context";

export const metadata = { title: "Accounting" };

export default async function AccountingPage({ searchParams }: PageProps<"/admin/accounting">) {
  const { timeZone, upToDate } = await openAccounting("/admin/accounting");
  const { period, from, to } = accountingPeriod(await searchParams, timeZone);
  const [data, opening, stock] = await Promise.all([accountingOverview(prisma, from, to), openingBalances(prisma), stockCheck(prisma)]);
  const { profit } = data;
  const query = `?from=${period.fromInput}&to=${period.toInput}`;

  return (
    <>
      <AdminPageHeader
        title="Accounting"
        description="Delivered website orders, their payments and refunds are added here by themselves."
        actions={
          <>
            <ButtonLink size="sm" href="/admin/accounting/purchases/new">
              New purchase
            </ButtonLink>
            <ButtonLink size="sm" href="/admin/accounting/sales/new">
              New invoice
            </ButtonLink>
            <ButtonLink size="sm" href="/admin/accounting/vouchers/new">
              New voucher
            </ButtonLink>
          </>
        }
      />
      <AccountingNotices upToDate={upToDate} />
      {opening.voucher ? null : (
        <Alert tone="info" className="mb-6" title="First time here? Start with what you already have">
          Enter your cash, bank balance, loans and the stock already in the shop on the{" "}
          <Link href="/admin/accounting/opening" className={textLink}>
            opening balances
          </Link>{" "}
          page. Until then the balances below only show what happened since.
        </Alert>
      )}

      <h2 className="mb-3 font-sans text-sm font-semibold">Right now</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Cash and bank" value={formatBDT(data.moneyTotal)} tone={data.moneyTotal < 0 ? "danger" : undefined} href="#money" />
        <StatCard
          label="Customers owe you"
          value={formatBDT(data.receivable)}
          hint={data.advances > 0 ? `${formatBDT(data.advances)} paid in advance for undelivered orders` : undefined}
          href="/admin/accounting/parties?type=CUSTOMER&due=1"
        />
        <StatCard label="You owe suppliers" value={formatBDT(data.payable)} tone={data.payable > 0 ? "warning" : undefined} href="/admin/accounting/parties?due=1" />
        <StatCard
          label="Stock at cost price"
          value={formatBDT(data.stock)}
          hint={stock.difference ? `The shelves hold ${formatBDT(stock.onHand + stock.inOrders)}: check` : undefined}
          href="/admin/accounting/opening#stock"
        />
      </div>

      <h2 className="mb-3 mt-8 font-sans text-sm font-semibold">In a period</h2>
      <PeriodFilter basePath="/admin/accounting" period={period} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Net sales" value={formatBDT(profit.netSales)} href={`/admin/accounting/sales${query}`} />
        <StatCard label="Purchases" value={formatBDT(data.purchases.total)} hint={`${data.purchases.count} purchase${data.purchases.count === 1 ? "" : "s"}`} href={`/admin/accounting/purchases${query}`} />
        <StatCard label="Expenses" value={formatBDT(profit.expenseTotal)} hint="Without the cost of the goods sold" href={`/admin/accounting/reports${query}`} />
        <StatCard
          label={profit.netProfit < 0 ? "Net loss" : "Net profit"}
          value={formatBDT(profit.netProfit)}
          hint={`Gross profit ${formatBDT(profit.grossProfit)}`}
          tone={profit.netProfit < 0 ? "danger" : profit.netProfit > 0 ? "success" : undefined}
          href={`/admin/accounting/reports${query}`}
        />
      </div>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <div id="money" className="scroll-mt-24">
          <Panel title="Cash and bank">
            <DefinitionList
              items={data.money.map((account) => ({
                label: account.name,
                value: (
                  <Link href={`/admin/accounting/ledger?account=${account.id}`} className="tabular-nums hover:underline">
                    <Amount value={account.balance} />
                  </Link>
                ),
              }))}
            />
          </Panel>
        </div>
        <div className="min-w-0">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-sans text-base font-semibold">Latest entries</h2>
            <Link href="/admin/accounting/vouchers" className={`text-sm ${textLink}`}>
              All vouchers
            </Link>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Voucher</Th>
                <Th>Details</Th>
                <Th align="right">Amount</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {data.recent.length === 0 ? <EmptyRow colSpan={5}>Nothing has been entered yet.</EmptyRow> : null}
              {data.recent.map((voucher) => (
                <tr key={voucher.id}>
                  <Td className="whitespace-nowrap">{formatDay(voucher.date)}</Td>
                  <Td className="whitespace-nowrap">
                    <Link href={`/admin/accounting/vouchers/${voucher.id}`} className={textLink}>
                      {voucher.number}
                    </Link>
                    <span className="block text-xs text-muted">{VOUCHER_TYPE_LABELS[voucher.type]}</span>
                  </Td>
                  <Td>{voucher.narration ?? voucher.party?.name}</Td>
                  <Td align="right">{formatBDT(toMinor(voucher.amount))}</Td>
                  <Td>
                    <StatusBadge status={voucher.status} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </div>
    </>
  );
}
