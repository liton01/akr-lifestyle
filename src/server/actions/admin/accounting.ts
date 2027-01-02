"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { idSchema } from "@/lib/validation/common";
import { formToObject, runAction } from "@/server/action";
import { requireActionPermission } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { deleteAccount, matchStock, saveAccount, saveOpeningBalances, setAccountActive } from "@/server/services/accounting/accounts";
import { accountingDayOf } from "@/server/services/accounting/books";
import { createInvoice, returnInvoice, settleInvoice, voidInvoice } from "@/server/services/accounting/invoices";
import { saveParty, setPartyActive } from "@/server/services/accounting/parties";
import { createPurchase, returnPurchase, settlePurchase, voidPurchase } from "@/server/services/accounting/purchases";
import { createVoucher, voidVoucher } from "@/server/services/accounting/vouchers";

const BASE = "/admin/accounting";
const allowed = () => requireActionPermission("accounting:manage");
const today = async () => accountingDayOf(new Date(), (await getSettings()).general.timeZone);

/** Run an action and, when it worked, open a page that shows what was saved. */
async function saveAndOpen(save: () => Promise<string>): Promise<ActionResult> {
  let target: string | null = null;
  const result = await runAction(async () => {
    target = await save();
    return { ok: true };
  });
  if (target) redirect(target);
  return result;
}

// ─── Vouchers ────────────────────────────────────────────────────────────────

export async function createVoucherAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return saveAndOpen(async () => {
    const voucher = await createVoucher(prisma, await allowed(), formToObject(formData));
    return `${BASE}/vouchers/${voucher.id}?saved=${voucher.number}`;
  });
}

export async function voidVoucherAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await voidVoucher(prisma, await allowed(), formToObject(formData));
    refresh();
    return { ok: true, message: "Voucher voided." };
  });
}

// ─── Purchases ───────────────────────────────────────────────────────────────

export async function createPurchaseAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return saveAndOpen(async () => {
    const purchase = await createPurchase(prisma, await allowed(), formToObject(formData));
    return `${BASE}/purchases/${purchase.id}?saved=${purchase.number}`;
  });
}

export async function settlePurchaseAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return saveAndOpen(async () => {
    const input = formToObject(formData);
    const { number } = await settlePurchase(prisma, await allowed(), input);
    return `${BASE}/purchases/${idSchema.parse(input.id)}?saved=${number}`;
  });
}

export async function returnPurchaseAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return saveAndOpen(async () => {
    const input = formToObject(formData);
    const { number } = await returnPurchase(prisma, await allowed(), input);
    return `${BASE}/purchases/${idSchema.parse(input.id)}?saved=${number}`;
  });
}

export async function voidPurchaseAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await voidPurchase(prisma, await allowed(), formToObject(formData));
    refresh();
    return { ok: true, message: "Purchase voided." };
  });
}

// ─── Staff invoices ──────────────────────────────────────────────────────────

export async function createInvoiceAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return saveAndOpen(async () => {
    const invoice = await createInvoice(prisma, await allowed(), formToObject(formData));
    return `${BASE}/sales/${invoice.id}?saved=${invoice.number}`;
  });
}

export async function settleInvoiceAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return saveAndOpen(async () => {
    const input = formToObject(formData);
    const { number } = await settleInvoice(prisma, await allowed(), input);
    return `${BASE}/sales/${idSchema.parse(input.id)}?saved=${number}`;
  });
}

export async function returnInvoiceAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return saveAndOpen(async () => {
    const input = formToObject(formData);
    const { number } = await returnInvoice(prisma, await allowed(), input);
    return `${BASE}/sales/${idSchema.parse(input.id)}?saved=${number}`;
  });
}

export async function voidInvoiceAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await voidInvoice(prisma, await allowed(), formToObject(formData));
    refresh();
    return { ok: true, message: "Invoice voided." };
  });
}

// ─── Suppliers and customers ─────────────────────────────────────────────────

export async function savePartyAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const isNew = !formData.get("id");
  let createdId: string | null = null;
  const result = await runAction(async () => {
    const party = await saveParty(prisma, await allowed(), formToObject(formData), await today());
    if (isNew) createdId = party.id;
    else refresh();
    return { ok: true, message: "Saved." };
  });
  if (createdId) redirect(`${BASE}/parties/${createdId}`);
  return result;
}

const activeSchema = z.object({ id: idSchema, active: z.enum(["true", "false"]) });

export async function setPartyActiveAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { id, active } = activeSchema.parse(formToObject(formData));
    await setPartyActive(prisma, await allowed(), id, active === "true");
    refresh();
    return { ok: true };
  });
}

// ─── Accounts, opening balances and stock ────────────────────────────────────

export async function saveAccountAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const account = await saveAccount(prisma, await allowed(), formToObject(formData));
    refresh();
    return { ok: true, message: `${account.name} saved.` };
  });
}

export async function setAccountActiveAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { id, active } = activeSchema.parse(formToObject(formData));
    await setAccountActive(prisma, await allowed(), id, active === "true");
    refresh();
    return { ok: true };
  });
}

export async function deleteAccountAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await deleteAccount(prisma, await allowed(), idSchema.parse(formData.get("id")));
    refresh();
    return { ok: true };
  });
}

export async function saveOpeningBalancesAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const amounts = [...formData.entries()].flatMap(([key, value]) =>
      key.startsWith("amount:") && typeof value === "string" ? [{ accountId: key.slice(7), amount: value.trim() || "0" }] : [],
    );
    const { number } = await saveOpeningBalances(prisma, await allowed(), { date: formData.get("date"), amounts });
    refresh();
    return { ok: true, message: number ? `Opening balances saved (${number}).` : "Opening balances cleared." };
  });
}

export async function matchStockAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { number } = await matchStock(prisma, await allowed(), formToObject(formData), await today());
    refresh();
    return { ok: true, message: number ? `Stock in the books corrected (${number}).` : "The stock already matches." };
  });
}
