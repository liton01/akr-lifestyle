import { expect, test, type Browser } from "@playwright/test";

/** Staff have the inbox open in their own browser before any question arrives. */
async function openInbox(browser: Browser) {
  const staff = await (await browser.newContext()).newPage();
  await staff.goto("/login?next=/admin/inbox");
  await staff.getByLabel("Email").fill(process.env.ADMIN_EMAIL!);
  await staff.getByRole("textbox", { name: "Password", exact: true }).fill(process.env.ADMIN_PASSWORD!);
  await staff.getByRole("button", { name: "Sign in" }).click();
  await staff.waitForURL((url) => url.pathname === "/admin/inbox");
  return staff;
}

test("a visitor without an account starts a live chat with a name and phone number", async ({ page, browser }) => {
  const name = `Visitor ${Date.now()}`;
  const staff = await openInbox(browser);
  await page.goto("/");
  await page.getByRole("button", { name: "Contact options" }).click();
  await page.getByRole("button", { name: "Live Chat" }).click();
  await expect(page.getByText("আপনাকে কিভাবে সহযোগিতা করতে পারি?")).toBeVisible();
  await page.getByRole("button", { name: /মেসেজ করুন/ }).click();

  // The back arrow returns to the welcome screen.
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: /মেসেজ করুন/ }).click();
  await page.getByRole("textbox", { name: "Full Name" }).fill(name);
  await page.getByRole("textbox", { name: "Phone Number" }).fill("12345");
  await page.getByRole("button", { name: "Start Chat" }).click();
  await expect(page.getByText(/Enter a valid Bangladeshi mobile number/)).toBeVisible();
  await page.getByRole("textbox", { name: "Phone Number" }).fill("1712345678");
  await page.getByRole("button", { name: "Start Chat" }).click();
  await page.getByRole("textbox", { name: "Message our team" }).fill("Is the clutch available in black?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("With our team. Their reply will appear here.")).toBeVisible();

  await staff.getByRole("link", { name: new RegExp(name) }).click();
  await expect(staff.getByRole("link", { name: "01712345678" })).toHaveAttribute("href", "tel:01712345678");
  const reply = staff.getByRole("textbox", { name: `Reply to ${name}` });
  await reply.fill("Yes, it is.");
  await reply.press("Enter");
  await expect(page.getByText("Yes, it is.")).toBeVisible();

  // After a reload the visitor goes straight back to the chat; someone else starts from the beginning.
  await page.reload();
  await page.getByRole("button", { name: "Contact options" }).click();
  await page.getByRole("button", { name: "Live Chat" }).click();
  await expect(page.getByText("Yes, it is.")).toBeVisible();
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto("/");
  await stranger.getByRole("button", { name: "Contact options" }).click();
  await stranger.getByRole("button", { name: "Live Chat" }).click();
  await expect(stranger.getByRole("button", { name: /মেসেজ করুন/ })).toBeVisible();
  await expect(stranger.getByText("Yes, it is.")).toHaveCount(0);
  await Promise.all([stranger.context().close(), staff.context().close()]);
});

test("a customer chats live with the store and gets the reply in the chat box", async ({ page, browser }) => {
  const name = `Chat Shopper ${Date.now()}`;
  await page.goto("/register");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill(`chat-${Date.now()}@test.local`);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill("Shopper-Pass-2026");
  await page.getByLabel("Confirm password").fill("Shopper-Pass-2026");
  await page.getByRole("checkbox", { name: /I agree/ }).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL((url) => url.pathname === "/account");

  // The customer gives the AI a name of their own.
  await page.getByRole("button", { name: "Contact options" }).click();
  await page.getByRole("button", { name: "Ask ShopBuddy" }).click();
  await page.getByRole("button", { name: "Give me a name you like" }).click();
  await page.getByLabel("Name your assistant").fill("Riya");
  await page.getByRole("button", { name: "Save names" }).click();
  await expect(page.getByRole("dialog", { name: "Riya" })).toBeVisible();
  await page.getByRole("button", { name: "Close chat" }).click();

  const staff = await openInbox(browser);
  await expect(staff.getByRole("link", { name: new RegExp(name) })).toHaveCount(0);

  await page.getByRole("button", { name: "Contact options" }).click();
  await page.getByRole("button", { name: "Live Chat" }).click();
  await page.getByRole("button", { name: /মেসেজ করুন/ }).click();
  // The account already knows the name; the phone number wasn't given when registering.
  await expect(page.getByRole("textbox", { name: "Full Name" })).toHaveValue(name);
  await page.getByRole("textbox", { name: "Phone Number" }).fill("01812345678");
  await page.getByRole("button", { name: "Start Chat" }).click();
  await page.getByRole("textbox", { name: "Message our team" }).fill("Can you gift wrap the clutch?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("With our team. Their reply will appear here.")).toBeVisible();

  // The question appears in the inbox without reloading, and so does the reply in the chat box.
  await staff.getByRole("link", { name: new RegExp(name) }).click();
  const reply = staff.getByRole("textbox", { name: `Reply to ${name}` });
  await reply.fill("Yes, gift wrapping is free.");
  await reply.press("Enter");
  await expect(reply).toHaveValue("");
  await expect(page.getByText("Yes, gift wrapping is free.")).toBeVisible();
  await expect(page.getByText("With our team. Their reply will appear here.")).toBeHidden();

  // A reply sent while the chat is closed is counted on the button and is there after a reload.
  await page.getByRole("button", { name: "Close chat" }).click();
  await reply.fill("Shall we add it to your order?");
  await reply.press("Enter");
  await expect(reply).toHaveValue("");
  await page.reload();
  await page.getByRole("button", { name: "Contact options (1 new from our team)" }).click();
  await page.getByRole("button", { name: /Live Chat 1 new reply/ }).click();
  await expect(page.getByText("Can you gift wrap the clutch?")).toBeVisible();
  await expect(page.getByText("Shall we add it to your order?")).toBeVisible();

  // Once staff mark it resolved, the customer's next message goes to the AI again.
  await staff.getByRole("button", { name: "Mark resolved" }).click();
  await expect(page.getByRole("textbox", { name: "Message Riya" })).toBeVisible();
  await staff.context().close();
});
