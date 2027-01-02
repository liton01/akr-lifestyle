"use client";

import type { LedgerAccountType, PartyType } from "@prisma/client";
import { useState } from "react";
import { FormMessage, SubmitButton } from "@/components/ui/client";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { useActionForm } from "@/components/ui/use-action-form";
import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPES } from "@/lib/accounting";
import type { ActionResult, FieldErrors } from "@/lib/action-result";
import { formatBDT, minorToInput, parseMoney } from "@/lib/money";
import { saveAccountAction, saveOpeningBalancesAction, savePartyAction, voidInvoiceAction, voidPurchaseAction, voidVoucherAction } from "@/server/actions/admin/accounting";

const errorsOf = (state: ActionResult | null): FieldErrors => (state && !state.ok ? (state.fieldErrors ?? {}) : {});

const VOID = {
  voucher: { action: voidVoucherAction, label: "Void this voucher", hint: "It stays in the list, marked void, and no longer counts anywhere. Enter the right one again as a new voucher." },
  purchase: { action: voidPurchaseAction, label: "Void this purchase", hint: "For a purchase entered by mistake. Its stock, cost price, dues and payments all go back." },
  invoice: { action: voidInvoiceAction, label: "Void this invoice", hint: "For an invoice entered by mistake. Its goods go back into stock, and its dues and payments are cancelled." },
};

/** Entries are never deleted: voiding keeps the record and the reason. */
export function VoidForm({ kind, id }: { kind: keyof typeof VOID; id: string }) {
  const { action, label, hint } = VOID[kind];
  const { state, pending, formProps } = useActionForm<ActionResult>(action);
  return (
    <details className="rounded-xl border border-line bg-white p-5 shadow-sm sm:p-6" open={state?.ok === false || undefined}>
      <summary className="cursor-pointer text-base font-semibold text-danger">{label}</summary>
      <form {...formProps} className="mt-3 space-y-4" noValidate>
        <input type="hidden" name="id" value={id} />
        <p className="text-sm text-muted">{hint}</p>
        <FormMessage state={state} />
        <Field label="Reason" name="void-reason" required errors={errorsOf(state).reason}>
          {(p) => <Input {...p} name="reason" maxLength={300} placeholder="e.g. Entered twice" />}
        </Field>
        <SubmitButton pending={pending} pendingText="Working…" variant="danger">
          {label}
        </SubmitButton>
      </form>
    </details>
  );
}

export type PartyValues = { id: string; name: string; phone: string | null; email: string | null; address: string | null; note: string | null };

export function PartyForm({ type, party }: { type: PartyType; party?: PartyValues }) {
  const { state, pending, formProps } = useActionForm<ActionResult>(savePartyAction);
  const errors = errorsOf(state);
  const supplier = type === "SUPPLIER";
  return (
    <form {...formProps} className="space-y-4" noValidate>
      <input type="hidden" name="type" value={type} />
      {party ? <input type="hidden" name="id" value={party.id} /> : null}
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" name="name" required errors={errors.name}>
          {(p) => <Input {...p} defaultValue={party?.name} maxLength={120} />}
        </Field>
        <Field label="Phone" name="phone" errors={errors.phone}>
          {(p) => <Input {...p} type="tel" defaultValue={party?.phone ?? ""} maxLength={30} />}
        </Field>
        <Field label="Email" name="email" errors={errors.email}>
          {(p) => <Input {...p} type="email" defaultValue={party?.email ?? ""} />}
        </Field>
        <Field label="Address" name="address" errors={errors.address}>
          {(p) => <Input {...p} defaultValue={party?.address ?? ""} maxLength={300} />}
        </Field>
        <Field label="Note" name="note" errors={errors.note}>
          {(p) => <Input {...p} defaultValue={party?.note ?? ""} maxLength={500} />}
        </Field>
        {party ? null : (
          <Field label={supplier ? "You already owe them (৳)" : "They already owe you (৳)"} name="openingBalance" errors={errors.openingBalance} hint="From before you started here. Leave empty if nothing.">
            {(p) => <Input {...p} inputMode="decimal" placeholder="0" />}
          </Field>
        )}
      </div>
      <SubmitButton pending={pending} pendingText="Saving…">
        {party ? "Save changes" : supplier ? "Add supplier" : "Add customer"}
      </SubmitButton>
    </form>
  );
}

export type AccountValues = { id: string; code: string; name: string; type: LedgerAccountType; isMoney: boolean; description: string | null; typeLocked: boolean; system: boolean };

export function AccountForm({ account }: { account?: AccountValues }) {
  const { state, pending, formProps } = useActionForm<ActionResult>(saveAccountAction);
  const errors = errorsOf(state);
  const [type, setType] = useState<LedgerAccountType>(account?.type ?? "EXPENSE");
  const field = (name: string) => `${account?.id ?? "new"}-${name}`;
  return (
    <form {...formProps} className="space-y-4" noValidate>
      {account ? <input type="hidden" name="id" value={account.id} /> : null}
      {account?.typeLocked ? <input type="hidden" name="type" value={type} /> : null}
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Type" name={field("type")} required errors={errors.type} hint={account?.typeLocked ? "Fixed, because the account is in use." : undefined}>
          {(p) => (
            <Select {...p} name="type" value={type} disabled={account?.typeLocked} onChange={(e) => setType(e.target.value as LedgerAccountType)}>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Code" name={field("code")} required errors={errors.code} hint="Sorts the list, e.g. 6100">
          {(p) => <Input {...p} name="code" inputMode="numeric" defaultValue={account?.code} maxLength={6} />}
        </Field>
        <Field label="Name" name={field("name")} required errors={errors.name}>
          {(p) => <Input {...p} name="name" defaultValue={account?.name} maxLength={80} />}
        </Field>
        <Field label="Description" name={field("description")} errors={errors.description}>
          {(p) => <Input {...p} name="description" defaultValue={account?.description ?? ""} maxLength={200} />}
        </Field>
      </div>
      {type === "ASSET" && !account?.system ? (
        <Checkbox name="isMoney" defaultChecked={account?.isMoney} label="Money can be paid from and received in this account" description="For a bank account, mobile banking or a second cash box." />
      ) : null}
      <SubmitButton pending={pending} pendingText="Saving…" size={account ? "sm" : "md"}>
        {account ? "Save changes" : "Add account"}
      </SubmitButton>
    </form>
  );
}

export type OpeningRow = { id: string; name: string; type: LedgerAccountType; isMoney: boolean; amount: number };

export function OpeningForm({ rows, date, today }: { rows: OpeningRow[]; date: string; today: string }) {
  const { state, pending, formProps } = useActionForm<ActionResult>(saveOpeningBalancesAction);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.id, r.amount ? minorToInput(r.amount) : ""])));
  const capital = rows.reduce((sum, r) => sum + (r.type === "ASSET" ? 1 : -1) * Math.max(parseMoney(amounts[r.id] ?? "") ?? 0, 0), 0);
  const groups = [
    { title: "Money you have", rows: rows.filter((r) => r.isMoney) },
    { title: "Other things the business owns", rows: rows.filter((r) => r.type === "ASSET" && !r.isMoney) },
    { title: "What the business owes", rows: rows.filter((r) => r.type === "LIABILITY") },
  ].filter((g) => g.rows.length);
  return (
    <form {...formProps} className="space-y-6" noValidate>
      <Field label="As of" name="date" required errors={errorsOf(state).date} className="max-w-xs">
        {(p) => <Input {...p} type="date" max={today} defaultValue={date} />}
      </Field>
      <div className="grid gap-6 lg:grid-cols-3">
        {groups.map((group) => (
          <fieldset key={group.title} className="space-y-3">
            <legend className="mb-3 text-sm font-semibold">{group.title}</legend>
            {group.rows.map((row) => (
              <div key={row.id} className="grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3">
                <label htmlFor={`opening-${row.id}`} className="text-sm">
                  {row.name}
                </label>
                <Input id={`opening-${row.id}`} name={`amount:${row.id}`} inputMode="decimal" placeholder="0" value={amounts[row.id] ?? ""} onChange={(e) => setAmounts((all) => ({ ...all, [row.id]: e.target.value }))} />
              </div>
            ))}
          </fieldset>
        ))}
      </div>
      <p className="text-sm text-muted" aria-live="polite">
        The rest, <strong className="text-ink">{formatBDT(capital)}</strong>, is recorded as the owner&apos;s capital.
      </p>
      <FormMessage state={state} />
      <SubmitButton pending={pending} pendingText="Saving…">
        Save opening balances
      </SubmitButton>
    </form>
  );
}
