# Accounting

**Admin → Accounting** keeps the books of the shop: purchases, sales, invoices, vouchers, dues and
reports. Only administrators can open it (`accounting:manage`), because it shows cost prices and profit.

| Page | What it is for |
|---|---|
| Accounts overview | Cash and bank, dues, stock value, and the result of a period |
| Purchases | Goods bought. Saving one adds the goods to stock and updates their cost price |
| Sales & invoices | Delivered website orders, and invoices written for sales outside the website |
| Vouchers | Every entry. Payment, receipt, contra and journal vouchers are typed in here |
| Suppliers & dues | Who is owed, who owes, and a statement for each of them |
| Ledger | All entries of one account, with a running balance |
| Profit & balance | Profit and loss, balance sheet, trial balance |
| Chart of accounts | The headings; add your own banks and kinds of expense |

Vouchers, purchases, invoices and reports can be printed; lists and reports can be exported as CSV.

## Starting

1. **Opening balances** (link on the overview page): enter cash, bank, mobile banking, belongings and
   loans for one day. The rest is recorded as the owner's capital.
2. On the same page, **Stock in the books**: add the goods already in the shop ("It is opening stock").
   Products without a cost price count as zero, so fill those in first.
3. Add suppliers and customers with what you already owe them or they owe you.

## What is recorded without typing

Website orders are added whenever an accounting page is opened, old orders included. Orders never wait
for accounting: if adding them fails, the page says so and tries again next time.

| Event | Debit | Credit |
|---|---|---|
| Order delivered | Customer dues (or Customer advances, when already paid), Discounts given | Sales, Delivery charges |
| … and its goods | Cost of goods sold | Stock of goods |
| Cash on delivery collected | Cash in hand | Customer dues |
| Online payment | Online payment gateway | Customer advances, or Customer dues after delivery |
| Refund | Sales returns (Customer advances before delivery) | The account the refund was paid from |
| Return put back in stock | Stock of goods | Cost of goods sold |
| Delivered, never paid, returned | Sales returns | Customer dues |

Courier costs, gateway fees and moving gateway money to the bank are not known to the website: enter
them as payment and contra vouchers.

## Rules

- Double entry: debits equal credits in every voucher. `postVouchers` in
  `src/server/services/accounting/books.ts` is the only code that writes vouchers.
- Nothing is edited or deleted. A mistake is **voided** with a reason (it stays visible and counts
  nowhere) and entered again; "Copy to a new voucher" saves the typing. Voiding a purchase or invoice
  also undoes its stock and payments. Once goods were returned it can no longer be voided.
- Stock is valued at the weighted average cost: `(stock × old cost + goods bought) ÷ all units`.
  A supplier's discount and transport charge are spread over the products.
- A payment to a supplier, or from a customer, settles the oldest bills first. Anything extra is kept as
  an advance.
- Stock changed by hand on the Inventory page is not an accounting entry. The overview shows when the
  stock in the books differs from the shelves; the opening balances page corrects it.
- Amounts are integer poisha in code. Accounting dates are calendar days in the store time zone.
- Every form carries a key, so a double click saves once.

## Code

`src/server/services/accounting/`: `books` (posting, numbers), `store-sync` (website orders), `vouchers`,
`purchases`, `invoices`, `parties`, `accounts` (chart, opening balances, stock check), `reports`.
Tables: `LedgerAccount`, `Party`, `Voucher`, `VoucherLine`, `Purchase`, `PurchaseItem`, `SalesInvoice`,
`SalesInvoiceItem`, `DocumentSequence` (migration `20270102140000_accounting`).
Tests: `tests/unit/accounting.test.ts`, `tests/integration/accounting.test.ts`, `tests/e2e/accounting.spec.ts`.
