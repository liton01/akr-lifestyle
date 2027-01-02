import type { LedgerAccountType, PartyType, PostingStatus, VoucherType } from "@prisma/client";

/** Accounts the store posts to by itself. Staff can rename them but not switch them off. */
export type SystemAccount =
  | "CASH"
  | "BANK"
  | "BKASH"
  | "NAGAD"
  | "ROCKET"
  | "GATEWAY"
  | "RECEIVABLE"
  | "INVENTORY"
  | "PAYABLE"
  | "ADVANCE"
  | "CAPITAL"
  | "SALES"
  | "DELIVERY_INCOME"
  | "SALES_DISCOUNT"
  | "SALES_RETURNS"
  | "COGS"
  | "STOCK_ADJUSTMENT";

type DefaultAccount = {
  code: string;
  name: string;
  type: LedgerAccountType;
  systemKey?: SystemAccount;
  isMoney?: boolean;
  description?: string;
};

/** The chart of accounts every store starts with (created the first time Accounting is used). */
export const DEFAULT_ACCOUNTS: readonly DefaultAccount[] = [
  { code: "1010", name: "Cash in hand", type: "ASSET", systemKey: "CASH", isMoney: true, description: "Cash, including cash on delivery collected" },
  { code: "1020", name: "Bank account", type: "ASSET", systemKey: "BANK", isMoney: true },
  { code: "1030", name: "bKash", type: "ASSET", systemKey: "BKASH", isMoney: true },
  { code: "1040", name: "Nagad", type: "ASSET", systemKey: "NAGAD", isMoney: true },
  { code: "1050", name: "Rocket", type: "ASSET", systemKey: "ROCKET", isMoney: true },
  { code: "1060", name: "Online payment gateway", type: "ASSET", systemKey: "GATEWAY", isMoney: true, description: "SSLCommerz money not yet moved to the bank" },
  { code: "1100", name: "Customer dues", type: "ASSET", systemKey: "RECEIVABLE", description: "What customers still owe (accounts receivable)" },
  { code: "1200", name: "Stock of goods", type: "ASSET", systemKey: "INVENTORY", description: "Unsold goods at cost price" },
  { code: "1300", name: "Advances and deposits paid", type: "ASSET" },
  { code: "1500", name: "Furniture and equipment", type: "ASSET" },
  { code: "2010", name: "Supplier dues", type: "LIABILITY", systemKey: "PAYABLE", description: "What the shop owes suppliers (accounts payable)" },
  { code: "2020", name: "Customer advances", type: "LIABILITY", systemKey: "ADVANCE", description: "Paid for orders that are not delivered yet" },
  { code: "2100", name: "Loans", type: "LIABILITY" },
  { code: "2200", name: "Unpaid expenses", type: "LIABILITY", description: "Salary, rent and bills owed" },
  { code: "3010", name: "Owner's capital", type: "EQUITY", systemKey: "CAPITAL", description: "Money put into the business, and opening balances" },
  { code: "3020", name: "Owner's drawings", type: "EQUITY", description: "Money the owner takes out" },
  { code: "4010", name: "Sales", type: "INCOME", systemKey: "SALES" },
  { code: "4020", name: "Delivery charges received", type: "INCOME", systemKey: "DELIVERY_INCOME" },
  { code: "4030", name: "Discounts given", type: "INCOME", systemKey: "SALES_DISCOUNT", description: "Reduces sales" },
  { code: "4040", name: "Sales returns and refunds", type: "INCOME", systemKey: "SALES_RETURNS", description: "Reduces sales" },
  { code: "4900", name: "Other income", type: "INCOME" },
  { code: "5010", name: "Cost of goods sold", type: "EXPENSE", systemKey: "COGS" },
  { code: "5020", name: "Stock loss and adjustments", type: "EXPENSE", systemKey: "STOCK_ADJUSTMENT", description: "Damaged, lost or recounted stock" },
  { code: "6010", name: "Courier and delivery", type: "EXPENSE" },
  { code: "6020", name: "Packaging", type: "EXPENSE" },
  { code: "6030", name: "Advertising", type: "EXPENSE", description: "Facebook, Google and other promotion" },
  { code: "6040", name: "Salaries and wages", type: "EXPENSE" },
  { code: "6050", name: "Rent", type: "EXPENSE" },
  { code: "6060", name: "Electricity, internet and phone", type: "EXPENSE" },
  { code: "6070", name: "Website and software", type: "EXPENSE" },
  { code: "6080", name: "Transport and travel", type: "EXPENSE" },
  { code: "6090", name: "Bank and mobile banking charges", type: "EXPENSE" },
  { code: "6900", name: "Other expenses", type: "EXPENSE" },
];

export const ACCOUNT_TYPE_LABELS: Record<LedgerAccountType, string> = {
  ASSET: "Assets",
  LIABILITY: "Liabilities",
  EQUITY: "Owner's equity",
  INCOME: "Income",
  EXPENSE: "Expenses",
};

export const ACCOUNT_TYPES = Object.keys(ACCOUNT_TYPE_LABELS) as LedgerAccountType[];

/** Assets and expenses grow with debits; everything else grows with credits. */
export function isDebitAccount(type: LedgerAccountType): boolean {
  return type === "ASSET" || type === "EXPENSE";
}

/** Debits minus credits, turned so that a normal balance of this account type is positive. */
export function naturalBalance(type: LedgerAccountType, debit: number, credit: number): number {
  return isDebitAccount(type) ? debit - credit : credit - debit;
}

export const VOUCHER_TYPE_LABELS: Record<VoucherType, string> = {
  PAYMENT: "Payment",
  RECEIPT: "Receipt",
  JOURNAL: "Journal",
  CONTRA: "Contra",
  PURCHASE: "Purchase",
  SALES: "Sales",
  PURCHASE_RETURN: "Purchase return",
  SALES_RETURN: "Sales return",
};

export const VOUCHER_TYPES = Object.keys(VOUCHER_TYPE_LABELS) as VoucherType[];

/** Vouchers staff type in themselves. The others come from purchases, invoices and website orders. */
export const MANUAL_VOUCHER_TYPES = ["PAYMENT", "RECEIPT", "CONTRA", "JOURNAL"] as const;
export type ManualVoucherType = (typeof MANUAL_VOUCHER_TYPES)[number];

export const MANUAL_VOUCHER_HINTS: Record<ManualVoucherType, string> = {
  PAYMENT: "Money going out: expenses, salary, rent, paying a supplier.",
  RECEIPT: "Money coming in: a customer paying dues, a loan, other income.",
  CONTRA: "Moving money between your own accounts, such as cash to bank.",
  JOURNAL: "Any other entry. Total debit must equal total credit.",
};

/** Number series. Website sales and staff invoices are both SALES vouchers with their own series. */
export const NUMBER_PREFIX = {
  PAYMENT: "PV",
  RECEIPT: "RV",
  JOURNAL: "JV",
  CONTRA: "CV",
  PURCHASE: "PUR",
  SALES: "SV",
  PURCHASE_RETURN: "DN",
  SALES_RETURN: "CN",
  INVOICE: "INV",
} as const;
export type NumberSeries = keyof typeof NUMBER_PREFIX;

export function documentNumber(series: NumberSeries, value: number): string {
  return `${NUMBER_PREFIX[series]}-${String(value).padStart(5, "0")}`;
}

export const PARTY_TYPE_LABELS: Record<PartyType, string> = { SUPPLIER: "Supplier", CUSTOMER: "Customer" };
export const POSTING_STATUS_LABELS: Record<PostingStatus, string> = { POSTED: "Posted", VOID: "Void" };

/** Accounts whose lines must say whose dues change, and which kind of party that is. */
export const PARTY_ACCOUNTS: Partial<Record<SystemAccount, PartyType>> = { RECEIVABLE: "CUSTOMER", PAYABLE: "SUPPLIER" };

export function partyTypeForAccount(systemKey: string | null): PartyType | null {
  return systemKey ? (PARTY_ACCOUNTS[systemKey as SystemAccount] ?? null) : null;
}

const UNITS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
/** Crore, lakh, thousand and hundred, as amounts are read in Bangladesh. */
const SCALES: [number, string][] = [
  [10_000_000, "crore"],
  [100_000, "lakh"],
  [1_000, "thousand"],
  [100, "hundred"],
];

function numberInWords(value: number): string {
  for (const [size, name] of SCALES) {
    if (value >= size) return `${numberInWords(Math.floor(value / size))} ${name} ${numberInWords(value % size)}`.trim();
  }
  return value < 20 ? UNITS[value]! : `${TENS[Math.floor(value / 10)]} ${UNITS[value % 10]}`.trim();
}

/** Poisha in words for printed vouchers, e.g. "Taka one lakh twenty thousand five hundred and poisha fifty only". */
export function amountInWords(minor: number): string {
  const taka = Math.floor(Math.abs(minor) / 100);
  const poisha = Math.abs(minor) % 100;
  return `Taka ${numberInWords(taka) || "zero"}${poisha ? ` and poisha ${numberInWords(poisha)}` : ""} only`;
}

/** What is still owed on a purchase or invoice. Below zero means money has to come back. */
export function amountDue(doc: { total: number; returnedAmount: number; paidAmount: number }): number {
  return doc.total - doc.returnedAmount - doc.paidAmount;
}
