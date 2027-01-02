import Link from "next/link";
import type { ReactNode } from "react";
import { EmptyRow, Table, Td, Th } from "@/components/admin/ui";
import { ACCOUNT_TYPE_LABELS, VOUCHER_TYPE_LABELS } from "@/lib/accounting";
import { formatBDT } from "@/lib/money";
import { cn } from "@/lib/utils";
import { groupByType, LEDGER_MAX_ROWS, type AccountBalance, type BalanceSheet, type Ledger, type ProfitAndLoss, type TrialBalance } from "@/server/services/accounting/reports";
import { Amount, formatDay, textLink } from "./parts";

/** The reports themselves, used both on the admin pages and on the printed sheets. */

/** Opens the ledger of an account for the same period; left out on paper. */
type AccountLink = ((accountId: string) => string) | undefined;

function Name({ children, href }: { children: ReactNode; href?: string }) {
  return href ? (
    <Link href={href} className="hover:underline">
      {children}
    </Link>
  ) : (
    children
  );
}

function Section({ title, rows, total, totalLabel, accountHref }: { title: string; rows: AccountBalance[]; total: number; totalLabel: string; accountHref: AccountLink }) {
  return (
    <>
      <tr>
        <td colSpan={2} className="px-4 pb-1 pt-5 text-xs font-semibold uppercase tracking-wider text-muted">
          {title}
        </td>
      </tr>
      {rows.map((row) => (
        <tr key={row.id}>
          <td className="px-4 py-1.5 pl-8">
            <Name href={accountHref?.(row.id)}>{row.name}</Name>
          </td>
          <td className="px-4 py-1.5 text-right tabular-nums">{formatBDT(row.balance)}</td>
        </tr>
      ))}
      <Total label={totalLabel} value={total} />
    </>
  );
}

function Total({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <tr className={cn("border-t", strong ? "border-ink bg-ivory/60 text-base font-bold" : "border-line font-semibold")}>
      <td className="px-4 py-2">{label}</td>
      <td className={cn("px-4 py-2 text-right tabular-nums", strong && value < 0 && "text-danger")}>{formatBDT(value)}</td>
    </tr>
  );
}

const sheet = "overflow-x-auto rounded-xl border border-line bg-white pb-3 shadow-sm print:border-0 print:shadow-none";

export function ProfitLossView({ report, accountHref }: { report: ProfitAndLoss; accountHref?: (accountId: string) => string }) {
  return (
    <div className={sheet}>
      <table className="w-full text-left text-sm">
        <tbody>
          <Section title="Sales" rows={report.sales} total={report.netSales} totalLabel="Net sales" accountHref={accountHref} />
          <Section title="Cost of the goods sold" rows={report.goods} total={report.costOfGoods} totalLabel="Total cost of goods" accountHref={accountHref} />
          <Total label="Gross profit" value={report.grossProfit} strong />
          {report.otherIncome.length ? <Section title="Other income" rows={report.otherIncome} total={report.otherIncomeTotal} totalLabel="Total other income" accountHref={accountHref} /> : null}
          <Section title="Expenses" rows={report.expenses} total={report.expenseTotal} totalLabel="Total expenses" accountHref={accountHref} />
          <Total label={report.netProfit < 0 ? "Net loss" : "Net profit"} value={report.netProfit} strong />
        </tbody>
      </table>
    </div>
  );
}

export function BalanceSheetView({ report, accountHref }: { report: BalanceSheet; accountHref?: (accountId: string) => string }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2 print:grid-cols-1">
      <div className={sheet}>
        <table className="w-full text-left text-sm">
          <tbody>
            <Section title="What the business has" rows={report.assets} total={report.assetTotal} totalLabel="Total assets" accountHref={accountHref} />
          </tbody>
        </table>
      </div>
      <div className={sheet}>
        <table className="w-full text-left text-sm">
          <tbody>
            <Section title="What the business owes" rows={report.liabilities} total={report.liabilityTotal} totalLabel="Total liabilities" accountHref={accountHref} />
            <tr>
              <td colSpan={2} className="px-4 pb-1 pt-5 text-xs font-semibold uppercase tracking-wider text-muted">
                Owner&apos;s share
              </td>
            </tr>
            {report.equity.map((row) => (
              <tr key={row.id}>
                <td className="px-4 py-1.5 pl-8">
                  <Name href={accountHref?.(row.id)}>{row.name}</Name>
                </td>
                <td className="px-4 py-1.5 text-right tabular-nums">{formatBDT(row.balance)}</td>
              </tr>
            ))}
            <tr>
              <td className="px-4 py-1.5 pl-8">{report.profit < 0 ? "Loss to date" : "Profit to date"}</td>
              <td className="px-4 py-1.5 text-right tabular-nums">{formatBDT(report.profit)}</td>
            </tr>
            <Total label="Total owner's share" value={report.equityTotal} />
            <Total label="Liabilities and owner's share" value={report.liabilityTotal + report.equityTotal} strong />
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TrialBalanceView({ report, accountHref }: { report: TrialBalance; accountHref?: (accountId: string) => string }) {
  return (
    <Table className="print:border-0 print:shadow-none">
      <thead>
        <tr>
          <Th>Code</Th>
          <Th>Account</Th>
          <Th align="right">Debit</Th>
          <Th align="right">Credit</Th>
        </tr>
      </thead>
      <tbody>
        {report.rows.length === 0 ? <EmptyRow colSpan={4}>Nothing has been posted up to this date.</EmptyRow> : null}
        {groupByType(report.rows).flatMap((group) => [
          <tr key={group.type}>
            <td colSpan={4} className="px-4 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-muted">
              {ACCOUNT_TYPE_LABELS[group.type]}
            </td>
          </tr>,
          ...group.rows.map((row) => (
            <tr key={row.id}>
              <Td className="py-1.5 font-mono text-xs">{row.code}</Td>
              <Td className="py-1.5">
                <Name href={accountHref?.(row.id)}>{row.name}</Name>
              </Td>
              <Td align="right" className="py-1.5">
                {row.debit ? formatBDT(row.debit) : ""}
              </Td>
              <Td align="right" className="py-1.5">
                {row.credit ? formatBDT(row.credit) : ""}
              </Td>
            </tr>
          )),
        ])}
      </tbody>
      <tfoot>
        <tr className="bg-ivory/60 font-bold">
          <Td />
          <Td>Total</Td>
          <Td align="right">{formatBDT(report.debit)}</Td>
          <Td align="right">{formatBDT(report.credit)}</Td>
        </tr>
      </tfoot>
    </Table>
  );
}

/** Entries with a running balance, for one account or one supplier or customer. */
export function LedgerView({ report, links = true }: { report: Ledger; links?: boolean }) {
  return (
    <>
      {report.truncated ? <p className="mb-3 text-sm text-warning">Only the first {LEDGER_MAX_ROWS.toLocaleString("en-IN")} entries are shown. Choose a shorter period to see the rest.</p> : null}
      <Table className="print:border-0 print:shadow-none">
        <thead>
          <tr>
            <Th>Date</Th>
            <Th>Voucher</Th>
            <Th>Details</Th>
            <Th align="right">Debit</Th>
            <Th align="right">Credit</Th>
            <Th align="right">Balance</Th>
          </tr>
        </thead>
        <tbody>
          <tr className="bg-ivory/30">
            <Td />
            <Td />
            <Td className="text-muted">Opening balance</Td>
            <Td />
            <Td />
            <Td align="right">{formatBDT(report.opening)}</Td>
          </tr>
          {report.rows.map((row) => (
            <tr key={row.id}>
              <Td className="whitespace-nowrap">{formatDay(row.date)}</Td>
              <Td className="whitespace-nowrap">
                {links ? (
                  <Link href={`/admin/accounting/vouchers/${row.voucherId}`} className={textLink}>
                    {row.number}
                  </Link>
                ) : (
                  row.number
                )}
                <span className="block text-xs text-muted">{VOUCHER_TYPE_LABELS[row.type]}</span>
              </Td>
              <Td>
                {row.narration ?? row.against}
                {row.narration && row.against ? <span className="block text-xs text-muted">{row.against}</span> : null}
              </Td>
              <Td align="right">{row.debit ? formatBDT(row.debit) : ""}</Td>
              <Td align="right">{row.credit ? formatBDT(row.credit) : ""}</Td>
              <Td align="right">
                <Amount value={row.balance} />
              </Td>
            </tr>
          ))}
          {report.rows.length === 0 ? <EmptyRow colSpan={6}>No entries in this period.</EmptyRow> : null}
        </tbody>
        <tfoot>
          <tr className="bg-ivory/60 font-semibold">
            <Td />
            <Td />
            <Td>Closing balance</Td>
            <Td align="right">{formatBDT(report.debit)}</Td>
            <Td align="right">{formatBDT(report.credit)}</Td>
            <Td align="right">{formatBDT(report.closing)}</Td>
          </tr>
        </tfoot>
      </Table>
    </>
  );
}
