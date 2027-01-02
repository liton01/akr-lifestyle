import { Download } from "lucide-react";
import { AccountingNotices } from "@/components/admin/accounting/parts";
import { LedgerView } from "@/components/admin/accounting/report-views";
import { PeriodFilter } from "@/components/admin/period-filter";
import { AdminPageHeader, FilterBar, FilterField, filterInput } from "@/components/admin/ui";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { ACCOUNT_TYPE_LABELS, isDebitAccount } from "@/lib/accounting";
import { firstParam } from "@/lib/utils";
import { prisma } from "@/server/db";
import { groupByType, ledger } from "@/server/services/accounting/reports";
import { accountingPeriod, openAccounting } from "../page-context";

export const metadata = { title: "Ledger" };
const PATH = "/admin/accounting/ledger";

export default async function LedgerPage({ searchParams }: PageProps<"/admin/accounting/ledger">) {
  const { upToDate, timeZone } = await openAccounting(PATH);
  const params = await searchParams;
  const accounts = await prisma.ledgerAccount.findMany({ orderBy: { code: "asc" } });
  const account = accounts.find((a) => a.id === firstParam(params.account)) ?? accounts.find((a) => a.systemKey === "CASH")!;
  const { period, from, to } = accountingPeriod(params, timeZone);
  const report = await ledger(prisma, { accountId: account.id, type: account.type }, from, to);
  const query = `account=${account.id}&from=${period.fromInput}&to=${period.toInput}`;

  return (
    <>
      <AdminPageHeader
        title={`Ledger: ${account.name}`}
        description={`${account.description ? `${account.description}. ` : ""}Debits ${isDebitAccount(account.type) ? "increase" : "decrease"} this balance.`}
        actions={
          <>
            <ButtonLink size="sm" variant="outline" href={`/print/accounting/reports/ledger?${query}`} target="_blank">
              Print
            </ButtonLink>
            <a href={`/admin/accounting/export/ledger?${query}`} className={buttonClasses("outline", "sm")}>
              <Download className="h-4 w-4" /> Export CSV
            </a>
          </>
        }
      />
      <AccountingNotices upToDate={upToDate} />
      <FilterBar action={PATH}>
        <input type="hidden" name="from" value={period.fromInput} />
        <input type="hidden" name="to" value={period.toInput} />
        <FilterField label="Account" htmlFor="account">
          <select key={account.id} id="account" name="account" defaultValue={account.id} className={`${filterInput} min-w-64`}>
            {groupByType(accounts).map((group) => (
              <optgroup key={group.type} label={ACCOUNT_TYPE_LABELS[group.type]}>
                {group.rows.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </FilterField>
      </FilterBar>
      <PeriodFilter basePath={PATH} period={period} params={{ account: account.id }} />
      <LedgerView report={report} />
    </>
  );
}
