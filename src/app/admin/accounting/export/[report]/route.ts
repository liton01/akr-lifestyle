import { ACCOUNT_TYPE_LABELS, POSTING_STATUS_LABELS, VOUCHER_TYPE_LABELS, VOUCHER_TYPES } from "@/lib/accounting";
import { toCsv } from "@/lib/csv";
import { fromMinor } from "@/lib/money";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { invoiceAmounts, listSales } from "@/server/services/accounting/invoices";
import { listPurchases, purchaseAmounts } from "@/server/services/accounting/purchases";
import { balanceSheet, ledger, profitAndLoss, trialBalance } from "@/server/services/accounting/reports";
import { listVouchers } from "@/server/services/accounting/vouchers";
import { accountingPeriod, bringUpToDate, dateFilter } from "../../page-context";

type Params = Record<string, string | undefined>;
type Sheet = { name: string; header: string[]; rows: unknown[][] };

const ALL = { page: 1, pageSize: 50_000 };
const day = (date: Date) => date.toISOString().slice(0, 10);

/** One spreadsheet, with the same filters as the page it was opened from. */
async function sheetFor(report: string, params: Params, timeZone: string): Promise<Sheet | null> {
  const dates = dateFilter(params);
  const { period, from, to } = accountingPeriod(params, timeZone);
  const range = `${period.fromInput}-to-${period.toInput}`;

  switch (report) {
    case "purchases": {
      const { rows } = await listPurchases(prisma, { q: params.q, dueOnly: params.due === "1", ...dates, ...ALL });
      return {
        name: "purchases",
        header: ["Date", "Purchase", "Supplier", "Supplier's bill", "Units", "Total", "Returned", "Paid", "Due", "Status"],
        rows: rows.map((p) => {
          const a = purchaseAmounts(p);
          const units = p.items.reduce((sum, i) => sum + i.quantity, 0);
          return [day(p.date), p.number, p.party.name, p.supplierInvoiceNo, units, ...[a.total, a.returnedAmount, a.paidAmount, p.status === "VOID" ? 0 : a.due].map(fromMinor), POSTING_STATUS_LABELS[p.status]];
        }),
      };
    }
    case "sales": {
      const source = params.source === "website" || params.source === "invoice" ? params.source : undefined;
      const { rows } = await listSales(prisma, { q: params.q, source, ...dates, ...ALL });
      return {
        name: "sales",
        header: ["Date", "Sale", "Website order", "Customer", "Phone", "Total", "Received", "Status"],
        rows: rows.map((s) => [
          day(s.date),
          s.number,
          s.order?.orderNumber,
          s.order?.customerName ?? s.salesInvoice?.customerName,
          s.order?.customerPhone ?? s.salesInvoice?.customerPhone,
          s.amount.toFixed(2),
          s.salesInvoice ? fromMinor(invoiceAmounts(s.salesInvoice).paidAmount) : s.order?.paidAmount.toFixed(2),
          POSTING_STATUS_LABELS[s.status],
        ]),
      };
    }
    case "vouchers": {
      const type = VOUCHER_TYPES.find((t) => t === params.type);
      const status = params.status === "POSTED" || params.status === "VOID" ? params.status : undefined;
      const { rows } = await listVouchers(prisma, { q: params.q, types: type ? [type] : undefined, status, ...dates, ...ALL });
      return {
        name: "vouchers",
        header: ["Date", "Voucher", "Type", "Status", "Description", "Reference", "Supplier or customer", "Account", "Debit", "Credit"],
        rows: rows.flatMap((v) =>
          v.lines.map((l) => [day(v.date), v.number, VOUCHER_TYPE_LABELS[v.type], POSTING_STATUS_LABELS[v.status], v.narration, v.reference, v.party?.name, l.account.name, l.debit.toFixed(2), l.credit.toFixed(2)]),
        ),
      };
    }
    case "ledger": {
      const party = params.party ? await prisma.party.findUnique({ where: { id: params.party } }) : null;
      const account = !party && params.account ? await prisma.ledgerAccount.findUnique({ where: { id: params.account } }) : null;
      if (!party && !account) return null;
      const book = await ledger(prisma, party ? { partyId: party.id, partyType: party.type } : { accountId: account!.id, type: account!.type }, from, to);
      return {
        name: `ledger-${range}`,
        header: ["Date", "Voucher", "Type", "Description", "Other accounts", "Debit", "Credit", "Balance"],
        rows: [
          ["", "", "", "Opening balance", "", "", "", fromMinor(book.opening)],
          ...book.rows.map((r) => [day(r.date), r.number, VOUCHER_TYPE_LABELS[r.type], r.narration, r.against, fromMinor(r.debit), fromMinor(r.credit), fromMinor(r.balance)]),
          ["", "", "", "Closing balance", "", fromMinor(book.debit), fromMinor(book.credit), fromMinor(book.closing)],
        ],
      };
    }
    case "trial": {
      const trial = await trialBalance(prisma, to);
      return {
        name: `trial-balance-${period.toInput}`,
        header: ["Code", "Account", "Type", "Debit", "Credit"],
        rows: [...trial.rows.map((r) => [r.code, r.name, ACCOUNT_TYPE_LABELS[r.type], fromMinor(r.debit), fromMinor(r.credit)]), ["", "Total", "", fromMinor(trial.debit), fromMinor(trial.credit)]],
      };
    }
    case "profit": {
      const pnl = await profitAndLoss(prisma, from, to);
      const lines = (group: string, rows: { name: string; balance: number }[]) => rows.map((r) => [group, r.name, fromMinor(r.balance)]);
      return {
        name: `profit-and-loss-${range}`,
        header: ["Group", "Account", "Amount"],
        rows: [
          ...lines("Sales", pnl.sales),
          ["", "Net sales", fromMinor(pnl.netSales)],
          ...lines("Cost of goods", pnl.goods),
          ["", "Gross profit", fromMinor(pnl.grossProfit)],
          ...lines("Other income", pnl.otherIncome),
          ...lines("Expenses", pnl.expenses),
          ["", "Total expenses", fromMinor(pnl.expenseTotal)],
          ["", "Net profit", fromMinor(pnl.netProfit)],
        ],
      };
    }
    case "balance": {
      const sheet = await balanceSheet(prisma, to);
      const lines = (group: string, rows: { name: string; balance: number }[]) => rows.map((r) => [group, r.name, fromMinor(r.balance)]);
      return {
        name: `balance-sheet-${period.toInput}`,
        header: ["Group", "Account", "Amount"],
        rows: [
          ...lines("Assets", sheet.assets),
          ["", "Total assets", fromMinor(sheet.assetTotal)],
          ...lines("Liabilities", sheet.liabilities),
          ["", "Total liabilities", fromMinor(sheet.liabilityTotal)],
          ...lines("Owner's share", sheet.equity),
          ["Owner's share", "Profit to date", fromMinor(sheet.profit)],
          ["", "Liabilities and owner's share", fromMinor(sheet.liabilityTotal + sheet.equityTotal)],
        ],
      };
    }
    default:
      return null;
  }
}

export async function GET(request: Request, { params }: RouteContext<"/admin/accounting/export/[report]">) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "accounting:manage")) return new Response("Forbidden", { status: 403 });
  const { report } = await params;
  const { general } = await getSettings();
  await bringUpToDate(general.timeZone);
  const sheet = await sheetFor(report, Object.fromEntries(new URL(request.url).searchParams), general.timeZone);
  if (!sheet) return new Response("Not found", { status: 404 });
  return new Response(toCsv(sheet.header, sheet.rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${sheet.name}.csv"`,
      "cache-control": "no-store",
    },
  });
}
