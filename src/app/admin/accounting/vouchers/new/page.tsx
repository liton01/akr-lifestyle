import { AccountingNotices, Tabs } from "@/components/admin/accounting/parts";
import { VoucherForm, type VoucherDraft } from "@/components/admin/accounting/voucher-form";
import { AdminPageHeader, Panel } from "@/components/admin/ui";
import { MANUAL_VOUCHER_HINTS, MANUAL_VOUCHER_TYPES, VOUCHER_TYPE_LABELS, type ManualVoucherType } from "@/lib/accounting";
import { minorToInput, toMinor } from "@/lib/money";
import { firstParam } from "@/lib/utils";
import { prisma } from "@/server/db";
import { partyBalances } from "@/server/services/accounting/parties";
import { formChoices, getVoucher, type AccountChoice, type PartyChoice, type VoucherDetail } from "@/server/services/accounting/vouchers";
import { openAccounting } from "../../page-context";

export const metadata = { title: "New voucher" };
const PATH = "/admin/accounting/vouchers";

const asInput = (minor: number) => (minor ? minorToInput(minor) : "");

/** The same voucher again, to change and save as a new one. */
function draftFrom(voucher: VoucherDetail): VoucherDraft {
  const lines = new Map<string, { accountId: string; partyId: string; memo: string; debit: number; credit: number }>();
  for (const line of voucher.lines) {
    // A payment split over several bills was typed in as one line.
    const key = line.partyId ? `${line.accountId}:${line.partyId}:${toMinor(line.debit) > 0}` : line.id;
    const entry = lines.get(key) ?? { accountId: line.accountId, partyId: line.partyId ?? "", memo: line.memo ?? "", debit: 0, credit: 0 };
    entry.debit += toMinor(line.debit);
    entry.credit += toMinor(line.credit);
    lines.set(key, entry);
  }
  const side = voucher.type === "RECEIPT" ? "debit" : "credit";
  const money = voucher.type === "JOURNAL" ? undefined : voucher.lines.find((l) => l.account.isMoney && toMinor(l[side]) > 0);
  const to = voucher.type === "CONTRA" ? voucher.lines.find((l) => l !== money) : undefined;
  return {
    moneyAccountId: money?.accountId ?? "",
    toAccountId: to?.accountId ?? "",
    amount: asInput(toMinor(voucher.amount)),
    narration: voucher.narration ?? "",
    reference: voucher.reference ?? "",
    lines: [...lines.entries()]
      .filter(([key]) => key !== money?.id)
      .map(([, l]) => ({ accountId: l.accountId, partyId: l.partyId, memo: l.memo, amount: asInput(l.debit + l.credit), debit: asInput(l.debit), credit: asInput(l.credit) })),
  };
}

function blankDraft(accounts: AccountChoice[], party: PartyChoice | undefined, due: number): VoucherDraft {
  const money = accounts.filter((a) => a.isMoney);
  const dues = party ? accounts.find((a) => a.systemKey === (party.type === "SUPPLIER" ? "PAYABLE" : "RECEIVABLE")) : undefined;
  return {
    moneyAccountId: money[0]?.id ?? "",
    toAccountId: money[1]?.id ?? "",
    amount: "",
    narration: "",
    reference: "",
    lines: party && dues ? [{ accountId: dues.id, partyId: party.id, amount: asInput(Math.max(due, 0)), debit: "", credit: "", memo: "" }] : [],
  };
}

export default async function NewVoucherPage({ searchParams }: PageProps<"/admin/accounting/vouchers/new">) {
  const { upToDate, today } = await openAccounting(`${PATH}/new`);
  const params = await searchParams;
  const copyId = firstParam(params.copy);
  const [{ accounts, parties }, balances, copied] = await Promise.all([formChoices(prisma), partyBalances(prisma), copyId ? getVoucher(prisma, copyId) : null]);
  const party = parties.find((p) => p.id === firstParam(params.party));
  const wanted = copied?.type ?? firstParam(params.type) ?? (party?.type === "CUSTOMER" ? "RECEIPT" : "PAYMENT");
  const type: ManualVoucherType = MANUAL_VOUCHER_TYPES.find((t) => t === wanted) ?? "PAYMENT";
  const copy = copied?.type === type ? copied : null;

  return (
    <>
      <AdminPageHeader title={`New ${VOUCHER_TYPE_LABELS[type].toLowerCase()} voucher`} back={{ href: PATH, label: "Vouchers" }} description={MANUAL_VOUCHER_HINTS[type]} />
      <AccountingNotices upToDate={upToDate} />
      <Tabs label="Type of voucher" items={MANUAL_VOUCHER_TYPES.map((t) => ({ href: `${PATH}/new?type=${t}`, label: VOUCHER_TYPE_LABELS[t], active: t === type }))} />
      <Panel>
        <VoucherForm
          key={`${type}:${copy?.id ?? ""}:${party?.id ?? ""}`}
          type={type}
          accounts={accounts}
          parties={parties}
          dues={Object.fromEntries(balances.byParty)}
          today={today}
          draft={copy ? draftFrom(copy) : blankDraft(accounts, party, party ? (balances.byParty.get(party.id) ?? 0) : 0)}
        />
      </Panel>
    </>
  );
}
