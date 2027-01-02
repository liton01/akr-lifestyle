"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormMessage, SubmitButton } from "@/components/ui/client";
import { Field, Input, Select } from "@/components/ui/form";
import { useActionForm } from "@/components/ui/use-action-form";
import { ACCOUNT_TYPE_LABELS, partyTypeForAccount, type ManualVoucherType } from "@/lib/accounting";
import type { ActionResult } from "@/lib/action-result";
import { formatBDT, parseMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { createVoucherAction } from "@/server/actions/admin/accounting";
import type { AccountChoice, PartyChoice } from "@/server/services/accounting/vouchers";
import { FormKey } from "./form-key";

export type VoucherDraftLine = { accountId: string; partyId: string; amount: string; debit: string; credit: string; memo: string };
export type VoucherDraft = { moneyAccountId: string; toAccountId: string; amount: string; narration: string; reference: string; lines: VoucherDraftLine[] };

const BLANK: VoucherDraftLine = { accountId: "", partyId: "", amount: "", debit: "", credit: "", memo: "" };
type Row = VoucherDraftLine & { key: number };

/** The kinds of account most often needed come first. */
const GROUP_ORDER: Record<ManualVoucherType, AccountChoice["type"][]> = {
  PAYMENT: ["EXPENSE", "LIABILITY", "ASSET", "EQUITY", "INCOME"],
  RECEIPT: ["INCOME", "ASSET", "LIABILITY", "EQUITY", "EXPENSE"],
  CONTRA: [],
  JOURNAL: ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"],
};

const amountOf = (text: string) => Math.max(parseMoney(text) ?? 0, 0);

export function VoucherForm({
  type,
  accounts,
  parties,
  dues,
  today,
  draft,
}: {
  type: ManualVoucherType;
  accounts: AccountChoice[];
  parties: PartyChoice[];
  /** What each party owes or is owed, in poisha. */
  dues: Record<string, number>;
  today: string;
  draft: VoucherDraft;
}) {
  const { state, pending, formProps } = useActionForm<ActionResult>(createVoucherAction);
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const journal = type === "JOURNAL";
  const [rows, setRows] = useState<Row[]>(() => {
    const lines = draft.lines.length ? draft.lines : journal ? [BLANK, BLANK] : [BLANK];
    return lines.map((line, key) => ({ ...line, key }));
  });
  const change = (key: number, patch: Partial<Row>) => setRows((all) => all.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const add = () => setRows((all) => [...all, { ...BLANK, key: Math.max(...all.map((r) => r.key), 0) + 1 }]);
  const remove = (key: number) => setRows((all) => all.filter((row) => row.key !== key));

  const filled = rows.filter((r) => r.accountId || r.amount || r.debit || r.credit || r.memo);
  const payload = JSON.stringify(
    filled.map((r) => ({ accountId: r.accountId, partyId: r.partyId, memo: r.memo, ...(journal ? { debit: r.debit, credit: r.credit } : { amount: r.amount }) })),
  );
  const debit = rows.reduce((sum, r) => sum + amountOf(r.debit), 0);
  const credit = rows.reduce((sum, r) => sum + amountOf(r.credit), 0);
  const total = rows.reduce((sum, r) => sum + amountOf(r.amount), 0);
  const money = accounts.filter((a) => a.isMoney);

  const moneySelect = (name: string, label: string, value: string) => (
    <Field label={label} name={name} required errors={errors[name]}>
      {(p) => (
        <Select {...p} defaultValue={value}>
          {money.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );

  return (
    <form {...formProps} className="space-y-5" noValidate>
      <input type="hidden" name="type" value={type} />
      <FormKey />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Date" name="date" required errors={errors.date}>
          {(p) => <Input {...p} type="date" max={today} defaultValue={today} />}
        </Field>
        {type === "PAYMENT" ? moneySelect("moneyAccountId", "Paid from", draft.moneyAccountId) : null}
        {type === "RECEIPT" ? moneySelect("moneyAccountId", "Received in", draft.moneyAccountId) : null}
        {type === "CONTRA" ? (
          <>
            {moneySelect("fromAccountId", "From", draft.moneyAccountId)}
            {moneySelect("toAccountId", "To", draft.toAccountId)}
            <Field label="Amount (৳)" name="amount" required errors={errors.amount}>
              {(p) => <Input {...p} inputMode="decimal" defaultValue={draft.amount} placeholder="0" />}
            </Field>
          </>
        ) : null}
        <Field label="Reference" name="reference" hint="Cheque, transaction or bill number" errors={errors.reference}>
          {(p) => <Input {...p} defaultValue={draft.reference} maxLength={120} />}
        </Field>
      </div>

      {type === "CONTRA" ? null : (
        <fieldset>
          <legend className="text-sm font-medium">{type === "PAYMENT" ? "What was it paid for?" : type === "RECEIPT" ? "What was it received for?" : "Entries"}</legend>
          <input type="hidden" name="lines" value={payload} />
          <ul className="mt-2 space-y-3">
            {rows.map((row, index) => {
              const account = accounts.find((a) => a.id === row.accountId);
              const partyType = partyTypeForAccount(account?.systemKey ?? null);
              const at = filled.indexOf(row);
              const bad = (field: string) => Boolean(errors[`lines.${at}.${field}`]);
              const due = partyType && row.partyId ? (dues[row.partyId] ?? 0) : null;
              return (
                <li key={row.key} className="rounded-lg border border-line bg-ivory/30 p-3">
                  <div className={cn("grid gap-3", journal ? "sm:grid-cols-[minmax(0,1fr)_8rem_8rem_2.5rem]" : "sm:grid-cols-[minmax(0,1fr)_10rem_2.5rem]")}>
                    <Select aria-label={`Account, line ${index + 1}`} aria-invalid={bad("accountId")} value={row.accountId} onChange={(e) => change(row.key, { accountId: e.target.value, partyId: "" })}>
                      <option value="">Choose an account</option>
                      {GROUP_ORDER[type].map((group) => {
                        const choices = accounts.filter((a) => a.type === group && (journal || !a.isMoney || a.id === row.accountId));
                        return choices.length ? (
                          <optgroup key={group} label={ACCOUNT_TYPE_LABELS[group]}>
                            {choices.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </optgroup>
                        ) : null;
                      })}
                    </Select>
                    {journal ? (
                      <>
                        <Input aria-label={`Debit, line ${index + 1}`} aria-invalid={bad("debit")} placeholder="Debit" inputMode="decimal" value={row.debit} onChange={(e) => change(row.key, { debit: e.target.value, ...(e.target.value ? { credit: "" } : {}) })} />
                        <Input aria-label={`Credit, line ${index + 1}`} aria-invalid={bad("credit")} placeholder="Credit" inputMode="decimal" value={row.credit} onChange={(e) => change(row.key, { credit: e.target.value, ...(e.target.value ? { debit: "" } : {}) })} />
                      </>
                    ) : (
                      <Input aria-label={`Amount, line ${index + 1}`} aria-invalid={bad("amount")} placeholder="Amount (৳)" inputMode="decimal" value={row.amount} onChange={(e) => change(row.key, { amount: e.target.value })} />
                    )}
                    <Button variant="ghost" size="icon" aria-label={`Remove line ${index + 1}`} disabled={rows.length === 1} onClick={() => remove(row.key)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className={cn("mt-3 grid gap-3", partyType && "sm:grid-cols-2")}>
                    {partyType ? (
                      <div>
                        <Select aria-label={`${partyType === "SUPPLIER" ? "Supplier" : "Customer"}, line ${index + 1}`} value={row.partyId} onChange={(e) => change(row.key, { partyId: e.target.value })}>
                          <option value="">{partyType === "SUPPLIER" ? "Choose the supplier" : "Choose the customer"}</option>
                          {parties
                            .filter((party) => party.type === partyType)
                            .map((party) => (
                              <option key={party.id} value={party.id}>
                                {party.name}
                                {party.phone ? ` (${party.phone})` : ""}
                              </option>
                            ))}
                        </Select>
                        {due === null ? null : (
                          <p className="mt-1 text-xs text-muted">
                            {due > 0 ? `${partyType === "SUPPLIER" ? "You owe" : "Owes you"} ${formatBDT(due)}. Older bills are settled first.` : due < 0 ? `Has an advance of ${formatBDT(-due)}.` : "Nothing is due."}
                          </p>
                        )}
                      </div>
                    ) : null}
                    <Input aria-label={`Note, line ${index + 1}`} placeholder="Note for this line (optional)" maxLength={200} value={row.memo} onChange={(e) => change(row.key, { memo: e.target.value })} />
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <Button variant="outline" size="sm" onClick={add}>
              <Plus className="h-4 w-4" /> Add line
            </Button>
            {journal ? (
              <p className="text-sm tabular-nums" aria-live="polite">
                Debit <strong>{formatBDT(debit)}</strong> · Credit <strong>{formatBDT(credit)}</strong>
                {debit !== credit ? <span className="ml-2 text-danger">Difference {formatBDT(Math.abs(debit - credit))}</span> : null}
              </p>
            ) : (
              <p className="text-sm tabular-nums" aria-live="polite">
                Total <strong className="text-lg">{formatBDT(total)}</strong>
              </p>
            )}
          </div>
        </fieldset>
      )}

      <Field label="Description" name="narration" errors={errors.narration}>
        {(p) => <Input {...p} defaultValue={draft.narration} maxLength={500} placeholder={type === "PAYMENT" ? "e.g. Shop rent for December" : undefined} />}
      </Field>
      <FormMessage state={state} />
      <SubmitButton pending={pending} pendingText="Saving…" disabled={pending || (journal && debit !== credit)}>
        Save voucher
      </SubmitButton>
    </form>
  );
}
