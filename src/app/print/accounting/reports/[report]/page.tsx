import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { openAccounting, accountingPeriod } from "@/app/admin/accounting/page-context";
import { formatDay } from "@/components/admin/accounting/parts";
import { BalanceSheetView, LedgerView, ProfitLossView, TrialBalanceView } from "@/components/admin/accounting/report-views";
import { Letterhead } from "@/components/admin/print-documents";
import { firstParam } from "@/lib/utils";
import { prisma } from "@/server/db";
import { balanceSheet, ledger, profitAndLoss, trialBalance } from "@/server/services/accounting/reports";

export const metadata = { title: "Report" };

export default async function PrintReportPage({ params, searchParams }: PageProps<"/print/accounting/reports/[report]">) {
  const { report } = await params;
  const { settings, timeZone } = await openAccounting("/admin/accounting/reports");
  const query = await searchParams;
  const { from, to } = accountingPeriod(query, timeZone);
  const period = `${formatDay(from)} to ${formatDay(to)}`;
  const page = (title: string, subject: string, date: string, body: ReactNode) => (
    <article className="text-ink">
      <Letterhead settings={settings} title={title} number={subject} date={date} />
      <div className="mt-6">{body}</div>
    </article>
  );

  switch (report) {
    case "profit":
      return page("Profit & loss", "", period, <ProfitLossView report={await profitAndLoss(prisma, from, to)} />);
    case "balance":
      return page("Balance sheet", "", `As of ${formatDay(to)}`, <BalanceSheetView report={await balanceSheet(prisma, to)} />);
    case "trial":
      return page("Trial balance", "", `As of ${formatDay(to)}`, <TrialBalanceView report={await trialBalance(prisma, to)} />);
    case "ledger": {
      const partyId = firstParam(query.party);
      if (partyId) {
        const party = await prisma.party.findUnique({ where: { id: partyId } });
        if (!party) notFound();
        return page("Statement", party.name, period, <LedgerView report={await ledger(prisma, { partyId, partyType: party.type }, from, to)} links={false} />);
      }
      const account = await prisma.ledgerAccount.findUnique({ where: { id: firstParam(query.account) ?? "" } });
      if (!account) notFound();
      return page("Ledger", account.name, period, <LedgerView report={await ledger(prisma, { accountId: account.id, type: account.type }, from, to)} links={false} />);
    }
    default:
      notFound();
  }
}
