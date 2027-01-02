import { Download } from "lucide-react";
import { AccountingNotices, formatDay, Tabs } from "@/components/admin/accounting/parts";
import { BalanceSheetView, ProfitLossView, TrialBalanceView } from "@/components/admin/accounting/report-views";
import { PeriodFilter } from "@/components/admin/period-filter";
import { AdminPageHeader } from "@/components/admin/ui";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { firstParam } from "@/lib/utils";
import { prisma } from "@/server/db";
import { balanceSheet, profitAndLoss, trialBalance } from "@/server/services/accounting/reports";
import { accountingPeriod, openAccounting } from "../page-context";

export const metadata = { title: "Profit and balance" };
const PATH = "/admin/accounting/reports";

const VIEWS = { profit: "Profit & loss", balance: "Balance sheet", trial: "Trial balance" } as const;
type View = keyof typeof VIEWS;

export default async function AccountingReportsPage({ searchParams }: PageProps<"/admin/accounting/reports">) {
  const { upToDate, timeZone } = await openAccounting(PATH);
  const params = await searchParams;
  const wanted = firstParam(params.view);
  const view: View = wanted === "balance" || wanted === "trial" ? wanted : "profit";
  const { period, from, to } = accountingPeriod(params, timeZone);
  const dates = `from=${period.fromInput}&to=${period.toInput}`;
  const accountHref = (accountId: string) => `/admin/accounting/ledger?account=${accountId}&${dates}`;

  return (
    <>
      <AdminPageHeader
        title={VIEWS[view]}
        description={view === "profit" ? `${formatDay(from)} to ${formatDay(to)}` : `As of ${formatDay(to)}`}
        actions={
          <>
            <ButtonLink size="sm" variant="outline" href={`/print/accounting/reports/${view}?${dates}`} target="_blank">
              Print
            </ButtonLink>
            <a href={`/admin/accounting/export/${view}?${dates}`} className={buttonClasses("outline", "sm")}>
              <Download className="h-4 w-4" /> Export CSV
            </a>
          </>
        }
      />
      <AccountingNotices upToDate={upToDate} />
      <Tabs label="Report" items={(Object.keys(VIEWS) as View[]).map((v) => ({ href: `${PATH}?view=${v}&${dates}`, label: VIEWS[v], active: v === view }))} />
      <PeriodFilter basePath={PATH} period={period} params={{ view }} />
      {view === "profit" ? (
        <div className="max-w-3xl">
          <ProfitLossView report={await profitAndLoss(prisma, from, to)} accountHref={accountHref} />
        </div>
      ) : view === "balance" ? (
        <BalanceSheetView report={await balanceSheet(prisma, to)} accountHref={accountHref} />
      ) : (
        <TrialBalanceView report={await trialBalance(prisma, to)} accountHref={accountHref} />
      )}
    </>
  );
}
