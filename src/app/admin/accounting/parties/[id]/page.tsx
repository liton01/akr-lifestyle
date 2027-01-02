import { Download } from "lucide-react";
import { notFound } from "next/navigation";
import { AccountingNotices } from "@/components/admin/accounting/parts";
import { PartyForm } from "@/components/admin/accounting/record-forms";
import { LedgerView } from "@/components/admin/accounting/report-views";
import { ActionButton } from "@/components/admin/action-button";
import { PeriodFilter } from "@/components/admin/period-filter";
import { AdminPageHeader, Panel, StatCard } from "@/components/admin/ui";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { PARTY_TYPE_LABELS } from "@/lib/accounting";
import { formatBDT } from "@/lib/money";
import { setPartyActiveAction } from "@/server/actions/admin/accounting";
import { prisma } from "@/server/db";
import { partyBalances } from "@/server/services/accounting/parties";
import { ledger } from "@/server/services/accounting/reports";
import { accountingPeriod, openAccounting } from "../../page-context";

export const metadata = { title: "Statement" };

export default async function PartyPage({ params, searchParams }: PageProps<"/admin/accounting/parties/[id]">) {
  const { id } = await params;
  const path = `/admin/accounting/parties/${id}`;
  const { upToDate, timeZone } = await openAccounting(path);
  const party = await prisma.party.findUnique({ where: { id } });
  if (!party) notFound();
  const { period, from, to } = accountingPeriod(await searchParams, timeZone);
  const [report, balances] = await Promise.all([ledger(prisma, { partyId: id, partyType: party.type }, from, to), partyBalances(prisma, [id])]);
  const balance = balances.byParty.get(id) ?? 0;
  const supplier = party.type === "SUPPLIER";
  const query = `party=${id}&from=${period.fromInput}&to=${period.toInput}`;

  return (
    <>
      <AdminPageHeader
        title={party.name}
        back={{ href: `/admin/accounting/parties?type=${party.type}`, label: "Suppliers & dues" }}
        description={[PARTY_TYPE_LABELS[party.type], party.phone, party.address, party.note].filter(Boolean).join(" · ")}
        actions={
          <>
            <ButtonLink size="sm" href={`/admin/accounting/vouchers/new?type=${supplier ? "PAYMENT" : "RECEIPT"}&party=${id}`}>
              {supplier ? "Pay" : "Receive money"}
            </ButtonLink>
            <ButtonLink size="sm" variant="outline" href={supplier ? `/admin/accounting/purchases/new?party=${id}` : `/admin/accounting/sales/new?party=${id}`}>
              {supplier ? "New purchase" : "New invoice"}
            </ButtonLink>
            <ButtonLink size="sm" variant="outline" href={`/print/accounting/reports/ledger?${query}`} target="_blank">
              Print statement
            </ButtonLink>
            <a href={`/admin/accounting/export/ledger?${query}`} className={buttonClasses("outline", "sm")}>
              <Download className="h-4 w-4" /> Export CSV
            </a>
          </>
        }
      />
      <AccountingNotices upToDate={upToDate} />
      <div className="mb-6 max-w-xs">
        <StatCard
          label={balance < 0 ? (supplier ? "Advance with the supplier" : "Customer's advance") : supplier ? "You owe" : "Owes you"}
          value={formatBDT(Math.abs(balance))}
          tone={balance > 0 ? "warning" : undefined}
        />
      </div>
      <PeriodFilter basePath={path} period={period} />
      <LedgerView report={report} />
      <Panel title="Details" className="mt-8 max-w-3xl">
        <PartyForm type={party.type} party={{ id: party.id, name: party.name, phone: party.phone, email: party.email, address: party.address, note: party.note }} />
      </Panel>
      <div className="mt-4">
        <ActionButton action={setPartyActiveAction} fields={{ id, active: String(!party.isActive) }} variant="ghost">
          {party.isActive ? "Hide from new entries" : "Show in new entries again"}
        </ActionButton>
      </div>
    </>
  );
}
