import Link from "next/link";
import { AccountingNotices, dayInput, textLink } from "@/components/admin/accounting/parts";
import { OpeningForm } from "@/components/admin/accounting/record-forms";
import { ActionButton } from "@/components/admin/action-button";
import { AdminPageHeader, DefinitionList, Panel } from "@/components/admin/ui";
import { Alert } from "@/components/ui/feedback";
import { formatBDT } from "@/lib/money";
import { matchStockAction } from "@/server/actions/admin/accounting";
import { prisma } from "@/server/db";
import { openingBalances, stockCheck } from "@/server/services/accounting/accounts";
import { openAccounting } from "../page-context";

export const metadata = { title: "Opening balances" };
const PATH = "/admin/accounting/opening";

export default async function OpeningPage() {
  const { upToDate, today } = await openAccounting(PATH);
  const [{ voucher, rows }, stock] = await Promise.all([openingBalances(prisma), stockCheck(prisma)]);
  const { difference } = stock;

  return (
    <>
      <AdminPageHeader title="Opening balances" back={{ href: "/admin/accounting", label: "Accounting" }} description="What the business had and owed on the day you start keeping its books here." />
      <AccountingNotices upToDate={upToDate} />
      <div className="space-y-6">
        <Panel
          title="Money, belongings and loans"
          description={
            voucher ? (
              <>
                Saved as{" "}
                <Link href={`/admin/accounting/vouchers/${voucher.id}`} className={textLink}>
                  {voucher.number}
                </Link>
                . Saving again replaces it.
              </>
            ) : (
              "Count the cash and look up the balances for one day, then enter them here."
            )
          }
        >
          <Alert tone="info" className="mb-5">
            Payments for website orders are added to these amounts from the first order on. If you already spent or banked that money, enter it as vouchers, or enter less here so that today&apos;s balance is right.
          </Alert>
          <OpeningForm key={voucher?.id ?? "new"} rows={rows.map((r) => ({ id: r.id, name: r.name, type: r.type, isMoney: r.isMoney, amount: r.amount }))} date={voucher ? dayInput(voucher.date) : today} today={today} />
        </Panel>

        <div id="stock" className="scroll-mt-24">
          <Panel title="Stock in the books" description="Compares the stock recorded here with the goods really in the shop, at cost price.">
            <div className="max-w-md">
              <DefinitionList
                items={[
                  { label: "Goods in stock", value: formatBDT(stock.onHand) },
                  ...(stock.inOrders ? [{ label: "Goods in orders not yet delivered", value: formatBDT(stock.inOrders) }] : []),
                  { label: "Recorded in the books", value: formatBDT(stock.inBooks) },
                  { label: "Difference", value: <strong className={difference ? "text-danger" : "text-success"}>{difference ? formatBDT(difference) : "None"}</strong> },
                ]}
              />
            </div>
            {stock.missingCost ? (
              <Alert tone="warning" className="mt-4">
                {stock.missingCost} product{stock.missingCost === 1 ? " in stock has" : "s in stock have"} no cost price and {stock.missingCost === 1 ? "counts" : "count"} as zero. Add {stock.missingCost === 1 ? "it" : "them"} on the{" "}
                <Link href="/admin/products" className={textLink}>
                  product pages
                </Link>{" "}
                first.
              </Alert>
            ) : null}
            {difference ? (
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-line p-4 text-sm">
                  <p className="mb-3 text-muted">These goods were already in the shop before you started here. Record them as the owner&apos;s capital.</p>
                  <ActionButton action={matchStockAction} fields={{ reason: "OPENING" }} variant="primary" confirm={{ title: "Record the opening stock?", description: `The stock in the books changes by ${formatBDT(difference)}.`, confirmLabel: "Record" }}>
                    It is opening stock
                  </ActionButton>
                </div>
                <div className="rounded-lg border border-line p-4 text-sm">
                  <p className="mb-3 text-muted">Stock was lost, damaged, recounted or changed by hand since. Record the difference as a stock gain or loss.</p>
                  <ActionButton action={matchStockAction} fields={{ reason: "ADJUSTMENT" }} confirm={{ title: "Record a stock correction?", description: `The stock in the books changes by ${formatBDT(difference)}, and so does your profit.`, confirmLabel: "Record" }}>
                    It is a gain or loss
                  </ActionButton>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-sm text-success">The stock in the books matches the shop.</p>
            )}
          </Panel>
        </div>
        <p className="text-sm text-muted">
          Old dues of suppliers and customers are entered when you add them on the{" "}
          <Link href="/admin/accounting/parties" className={textLink}>
            suppliers and dues
          </Link>{" "}
          page.
        </p>
      </div>
    </>
  );
}
