import type { PostingStatus, VoucherType } from "@prisma/client";
import Link from "next/link";
import { EmptyRow, Table, Td, Th } from "@/components/admin/ui";
import { Alert } from "@/components/ui/feedback";
import { VOUCHER_TYPE_LABELS } from "@/lib/accounting";
import { formatBDT, toMinor, type DecimalLike } from "@/lib/money";
import { formatDay, StatusBadge, textLink } from "./parts";

/** Parts shared by the purchase page and the invoice page. */

type DocumentVoucher = { id: string; number: string; type: VoucherType; status: PostingStatus; date: Date; amount: DecimalLike; voidReason: string | null };
type PaymentLine = { debit: DecimalLike; credit: DecimalLike; voucher: DocumentVoucher & { lines: { account: { name: string; isMoney: boolean } }[] } };

/** A document's own voucher, its returns and everything paid on it, oldest first. */
export function DocumentVouchers({ vouchers, payments }: { vouchers: DocumentVoucher[]; payments: PaymentLine[] }) {
  const rows = [
    ...vouchers.map((v) => ({ voucher: v, amount: toMinor(v.amount), through: null as string | null })),
    ...payments.map((p) => ({
      voucher: p.voucher as DocumentVoucher,
      amount: toMinor(p.debit) + toMinor(p.credit),
      through: p.voucher.lines.find((line) => line.account.isMoney)?.account.name ?? null,
    })),
  ];
  return (
    <section>
      <h2 className="mb-3 font-sans text-base font-semibold">Payments and vouchers</h2>
      <Table>
        <thead>
          <tr>
            <Th>Date</Th>
            <Th>Voucher</Th>
            <Th>Through</Th>
            <Th align="right">Amount</Th>
            <Th>Status</Th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? <EmptyRow colSpan={5}>Nothing yet.</EmptyRow> : null}
          {rows.map(({ voucher, amount, through }) => (
            <tr key={voucher.id} className={voucher.status === "VOID" ? "text-muted" : undefined}>
              <Td className="whitespace-nowrap">{formatDay(voucher.date)}</Td>
              <Td>
                <Link href={`/admin/accounting/vouchers/${voucher.id}`} className={textLink}>
                  {voucher.number}
                </Link>
                <span className="block text-xs text-muted">{VOUCHER_TYPE_LABELS[voucher.type]}</span>
              </Td>
              <Td>{through ?? "–"}</Td>
              <Td align="right">{formatBDT(amount)}</Td>
              <Td>
                <StatusBadge status={voucher.status} />
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}

export function VoidNotice({ what, vouchers }: { what: string; vouchers: DocumentVoucher[] }) {
  const reason = vouchers.find((v) => v.voidReason)?.voidReason;
  return (
    <Alert tone="warning" className="mb-4" title={`This ${what} is void and counts nowhere`}>
      {reason ? `Reason: ${reason}` : null}
    </Alert>
  );
}
