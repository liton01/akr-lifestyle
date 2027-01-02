import { expect, test, type Page } from "@playwright/test";

async function signInAsAdmin(page: Page) {
  await page.goto("/login?next=/admin");
  await page.getByLabel("Email").fill(process.env.ADMIN_EMAIL!);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/admin");
}

const pickProduct = async (page: Page, words: string) => {
  await page.getByRole("combobox", { name: "Find a product" }).fill(words);
  await page.getByRole("listbox", { name: "Products" }).getByRole("option").first().click();
};

test("administrator buys goods, sells them on an invoice, pays an expense and reads the profit", async ({ page, context }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/accounting");
  await expect(page.getByRole("heading", { name: "Accounting", exact: true })).toBeVisible();

  // Purchase: 10 pieces for 500 each, 2,000 paid now.
  await page.getByRole("link", { name: "New purchase" }).click();
  await page.getByLabel("New supplier's name").fill("Chawkbazar Traders");
  await page.getByLabel("New supplier's phone").fill("01811111111");
  await pickProduct(page, "aviator");
  await page.getByLabel("Quantity, line 1").fill("10");
  await page.getByLabel("Cost of one, line 1").fill("500");
  await page.getByLabel("Paid now (৳)").fill("2000");
  await expect(page.getByText("৳3,000 stays due.")).toBeVisible();
  await page.getByRole("button", { name: "Save purchase" }).click();
  await expect(page.getByText("PUR-00001 saved.")).toBeVisible();
  await expect(page.getByText("Partly paid")).toBeVisible();

  // Pay the rest from the page of the purchase.
  await expect(page.getByLabel("Amount (৳)")).toHaveValue("3000");
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await expect(page.getByText(/^PV-00002 saved/)).toBeVisible();
  await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();

  // Invoice with a product and something that is not a product. Money due needs a phone number.
  await page.goto("/admin/accounting/sales/new");
  await page.getByLabel("Customer's name").fill("Karim Ahmed");
  await pickProduct(page, "aviator");
  await page.getByLabel("Quantity, line 1").fill("2");
  await page.getByLabel("Price of one, line 1").fill("3000");
  await page.getByRole("button", { name: "Add something that is not a product" }).click();
  await page.getByLabel("Description, line 2").fill("Gift wrap");
  await page.getByLabel("Price of one, line 2").fill("100");
  await page.getByLabel("Received now (৳)").fill("1100");
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByText(/Enter the customer's name and phone number/)).toBeVisible();
  await page.getByLabel("Mobile number").fill("01722222222");
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByText(/^INV-00001 saved/)).toBeVisible();

  const [printed] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: "Print it" }).click()]);
  await expect(printed.getByText("Taka six thousand one hundred only")).toBeVisible();
  await printed.close();

  // Payment voucher for an expense.
  await page.goto("/admin/accounting/vouchers/new?type=PAYMENT");
  await page.getByLabel("Account, line 1").selectOption({ label: "Rent" });
  await page.getByLabel("Amount, line 1").fill("250");
  await page.getByLabel("Description").fill("Shop rent");
  await page.getByRole("button", { name: "Save voucher" }).click();
  await expect(page.getByText(/^PV-00003 saved/)).toBeVisible();
  const voucher = page.url();

  await page.goto("/admin/accounting/reports");
  await expect(page.getByRole("row", { name: /^Net sales/ })).toContainText("৳6,100");
  await expect(page.getByRole("row", { name: /^Total expenses/ })).toContainText("৳250");
  const profit = page.getByRole("row", { name: /^Net profit/ });
  const before = await profit.innerText();

  // A journal can only be saved once it balances.
  await page.goto("/admin/accounting/vouchers/new?type=JOURNAL");
  await page.getByLabel("Account, line 1").selectOption({ label: "Rent" });
  await page.getByLabel("Debit, line 1").fill("100");
  await page.getByLabel("Account, line 2").selectOption({ label: "Unpaid expenses" });
  await page.getByLabel("Credit, line 2").fill("90");
  await expect(page.getByText("Difference ৳10")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save voucher" })).toBeDisabled();

  // Voiding the expense gives the profit back.
  await page.goto(voucher);
  await page.getByText("Void this voucher").first().click();
  await page.getByLabel("Reason").fill("Entered twice");
  await page.getByRole("button", { name: "Void this voucher" }).click();
  await expect(page.getByText("This voucher is void and counts nowhere")).toBeVisible();
  await page.goto("/admin/accounting/reports");
  await expect(page.getByRole("row", { name: /^Total expenses/ })).toContainText("৳0");
  expect(await profit.innerText()).not.toBe(before);

  // Every other page opens, and the balance sheet balances.
  await page.goto("/admin/accounting/reports?view=balance");
  const total = async (name: RegExp) => (await page.getByRole("row", { name }).innerText()).split("৳")[1];
  expect(await total(/^Total assets/)).toBe(await total(/^Liabilities and owner's share/));
  for (const [path, heading] of [
    ["reports?view=trial", "Trial balance"],
    ["ledger", "Ledger: Cash in hand"],
    ["purchases", "Purchases"],
    ["sales", "Sales & invoices"],
    ["vouchers", "Vouchers"],
    ["parties", "Suppliers & dues"],
    ["accounts", "Chart of accounts"],
    ["opening", "Opening balances"],
  ] as const) {
    await page.goto(`/admin/accounting/${path}`);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
  const csv = await page.request.get("/admin/accounting/export/vouchers");
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect(await csv.text()).toContain("PUR-00001");
});

test("accounting is closed to visitors", async ({ page }) => {
  const download = await page.request.get("/admin/accounting/export/vouchers");
  expect(download.url()).toContain("/login");
  expect(download.headers()["content-type"]).not.toContain("csv");
  await page.goto("/admin/accounting");
  await expect(page).toHaveURL(/\/login/);
});
