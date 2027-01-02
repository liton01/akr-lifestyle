"use client";

import { Plus, Search, Trash2 } from "lucide-react";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FormMessage, SubmitButton } from "@/components/ui/client";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { useActionForm } from "@/components/ui/use-action-form";
import type { ActionResult, FieldErrors } from "@/lib/action-result";
import { formatBDT, minorToInput, parseMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  createInvoiceAction,
  createPurchaseAction,
  returnInvoiceAction,
  returnPurchaseAction,
  settleInvoiceAction,
  settlePurchaseAction,
} from "@/server/actions/admin/accounting";
import type { ProductChoice } from "@/server/services/accounting/goods";
import type { AccountChoice, PartyChoice } from "@/server/services/accounting/vouchers";
import { FormKey } from "./form-key";

const money = (text: string) => Math.max(parseMoney(text) ?? 0, 0);
const count = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : 0);
const errorsOf = (state: ActionResult | null): FieldErrors => (state && !state.ok ? (state.fieldErrors ?? {}) : {});

// ─────────────────────────────────────────────────────────────────────────────
// Product search
// ─────────────────────────────────────────────────────────────────────────────

/** Type a few letters of a name or SKU and pick the product; it is added to the list below. */
function ProductPicker({ products, onPick, note }: { products: ProductChoice[]; onPick: (product: ProductChoice) => void; note: (product: ProductChoice) => string }) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = open ? products.filter((p) => words.every((word) => `${p.label} ${p.sku}`.toLowerCase().includes(word))).slice(0, 8) : [];

  const pick = (product: ProductChoice) => {
    onPick(product);
    setQuery("");
    setActive(0);
    setOpen(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault(); // never send the form from the search box
      const product = matches[active];
      if (product) pick(product);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (matches.length) setActive((active + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
    } else if (event.key === "Escape") setOpen(false);
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted" aria-hidden="true" />
      <Input
        role="combobox"
        aria-label="Find a product"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={matches[active] ? `${listId}-${active}` : undefined}
        placeholder="Find a product by name or SKU"
        autoComplete="off"
        className="pl-9"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      <ul id={listId} role="listbox" aria-label="Products" hidden={!open} className="absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-lg border border-line bg-white p-1 shadow-lg">
        {matches.map((product, index) => (
          <li
            key={product.variantId}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === active}
            className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm", index === active && "bg-ivory")}
            onMouseEnter={() => setActive(index)}
            onMouseDown={(e) => {
              e.preventDefault(); // keep the focus in the search box
              pick(product);
            }}
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">{product.label}</span>
              <span className="block font-mono text-xs text-muted">{product.sku}</span>
            </span>
            <span className="shrink-0 text-right text-xs text-muted">{note(product)}</span>
          </li>
        ))}
        {matches.length ? null : <li className="px-3 py-2 text-sm text-muted">No product found.</li>}
      </ul>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared parts of the purchase and invoice forms
// ─────────────────────────────────────────────────────────────────────────────

function MoneyAccountSelect({ accounts, name, id, invalid }: { accounts: AccountChoice[]; name: string; id?: string; invalid?: boolean }) {
  return (
    <Select id={id} name={name} aria-invalid={invalid}>
      {accounts
        .filter((a) => a.isMoney)
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
    </Select>
  );
}

function PaidNow({ accounts, total, verb, errors }: { accounts: AccountChoice[]; total: number; verb: "Paid" | "Received"; errors: FieldErrors }) {
  const [paid, setPaid] = useState("");
  const due = total - money(paid);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={`${verb} now (৳)`} name="paidAmount" errors={errors.paidAmount} hint={due > 0 ? `${formatBDT(due)} stays due.` : undefined}>
        {(p) => (
          <div className="flex gap-2">
            <Input {...p} inputMode="decimal" placeholder="0" value={paid} onChange={(e) => setPaid(e.target.value)} />
            <Button variant="outline" className="shrink-0 px-3" disabled={total <= 0} onClick={() => setPaid(minorToInput(total))}>
              In full
            </Button>
          </div>
        )}
      </Field>
      <Field label={verb === "Paid" ? "Paid from" : "Received in"} name="moneyAccountId" errors={errors.moneyAccountId}>
        {(p) => <MoneyAccountSelect accounts={accounts} id={p.id} name={p.name} invalid={p["aria-invalid"]} />}
      </Field>
    </div>
  );
}

function FormTotals({ rows }: { rows: [string, number][] }) {
  return (
    <dl className="ml-auto w-full max-w-xs space-y-1 text-sm tabular-nums" aria-live="polite">
      {rows.map(([label, value], index) => (
        <div key={label} className={cn("flex justify-between", index === rows.length - 1 && "border-t border-line pt-2 text-lg font-semibold")}>
          <dt>{label}</dt>
          <dd>{formatBDT(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One product line: what it is, how many, and the price of one. */
function ItemRow({
  index,
  title,
  subtitle,
  quantity,
  price,
  priceLabel,
  badQuantity,
  badPrice,
  onQuantity,
  onPrice,
  onRemove,
}: {
  index: number;
  title: ReactNode;
  subtitle: ReactNode;
  quantity: string;
  price: string;
  priceLabel: string;
  badQuantity: boolean;
  badPrice: boolean;
  onQuantity: (value: string) => void;
  onPrice: (value: string) => void;
  onRemove: () => void;
}) {
  return (
    <li className="grid grid-cols-[1fr_1fr_2.5rem] items-center gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_6rem_8rem_7rem_2.5rem]">
      <div className="col-span-3 min-w-0 sm:col-span-1">
        {title}
        {subtitle}
      </div>
      <Input aria-label={`Quantity, line ${index + 1}`} aria-invalid={badQuantity} inputMode="numeric" value={quantity} onChange={(e) => onQuantity(e.target.value)} />
      <Input aria-label={`${priceLabel}, line ${index + 1}`} aria-invalid={badPrice} inputMode="decimal" placeholder={`${priceLabel} (৳)`} value={price} onChange={(e) => onPrice(e.target.value)} />
      <span className="hidden text-right text-sm tabular-nums sm:block">{formatBDT(count(quantity) * money(price))}</span>
      <Button variant="ghost" size="icon" aria-label={`Remove line ${index + 1}`} onClick={onRemove}>
        <Trash2 className="h-4 w-4" />
      </Button>
    </li>
  );
}

function ItemList({ children, priceLabel, empty }: { children: ReactNode[]; priceLabel: string; empty: string }) {
  if (!children.length) return <p className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{empty}</p>;
  return (
    <div className="rounded-lg border border-line">
      <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_6rem_8rem_7rem_2.5rem] gap-3 border-b border-line bg-ivory/50 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted sm:grid">
        <span>Item</span>
        <span>Quantity</span>
        <span>{priceLabel}</span>
        <span className="text-right">Total</span>
      </div>
      <ul className="divide-y divide-line">{children}</ul>
    </div>
  );
}

const nextKey = (rows: { key: number }[]) => rows.reduce((max, r) => Math.max(max, r.key), 0) + 1;

// ─────────────────────────────────────────────────────────────────────────────
// New purchase
// ─────────────────────────────────────────────────────────────────────────────

type PurchaseRow = { key: number; product: ProductChoice; quantity: string; unitCost: string };

export function PurchaseForm({ products, accounts, suppliers, supplierId, today }: { products: ProductChoice[]; accounts: AccountChoice[]; suppliers: PartyChoice[]; supplierId: string; today: string }) {
  const { state, pending, formProps } = useActionForm<ActionResult>(createPurchaseAction);
  const errors = errorsOf(state);
  const [supplier, setSupplier] = useState(supplierId);
  const [rows, setRows] = useState<PurchaseRow[]>([]);
  const [discount, setDiscount] = useState("");
  const [otherCost, setOtherCost] = useState("");
  const change = (key: number, patch: Partial<PurchaseRow>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const subtotal = rows.reduce((sum, r) => sum + count(r.quantity) * money(r.unitCost), 0);
  const total = Math.max(subtotal - money(discount), 0) + money(otherCost);

  const add = (product: ProductChoice) =>
    setRows((all) => {
      const same = all.find((r) => r.product.variantId === product.variantId);
      if (same) return all.map((r) => (r === same ? { ...r, quantity: String(count(r.quantity) + 1) } : r));
      return [...all, { key: nextKey(all), product, quantity: "1", unitCost: minorToInput(product.cost) }];
    });

  return (
    <form {...formProps} className="space-y-6" noValidate>
      <FormKey />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Date" name="date" required errors={errors.date}>
          {(p) => <Input {...p} type="date" max={today} defaultValue={today} />}
        </Field>
        <Field label="Supplier" name="partyId" required errors={errors.partyId}>
          {(p) => (
            <Select {...p} value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              <option value="">New supplier</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.phone ? ` (${s.phone})` : ""}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Supplier's bill number" name="supplierInvoiceNo" errors={errors.supplierInvoiceNo}>
          {(p) => <Input {...p} maxLength={60} />}
        </Field>
        {supplier ? null : (
          <>
            <Field label="New supplier's name" name="newPartyName" required errors={errors.newPartyName}>
              {(p) => <Input {...p} maxLength={120} />}
            </Field>
            <Field label="New supplier's phone" name="newPartyPhone" errors={errors.newPartyPhone}>
              {(p) => <Input {...p} type="tel" maxLength={30} />}
            </Field>
          </>
        )}
      </div>

      <div className="space-y-3">
        <ProductPicker products={products} onPick={add} note={(p) => `${p.stock} in stock${p.cost === null ? "" : ` · cost ${formatBDT(p.cost)}`}`} />
        <input type="hidden" name="items" value={JSON.stringify(rows.map((r) => ({ variantId: r.product.variantId, quantity: r.quantity, unitCost: r.unitCost })))} />
        <ItemList priceLabel="Cost of one" empty="Find a product above to add it to this purchase.">
          {rows.map((row, index) => (
            <ItemRow
              key={row.key}
              index={index}
              title={<span className="block truncate text-sm font-medium">{row.product.label}</span>}
              subtitle={<span className="block text-xs text-muted">{`${row.product.sku} · ${row.product.stock} in stock`}</span>}
              quantity={row.quantity}
              price={row.unitCost}
              priceLabel="Cost of one"
              badQuantity={Boolean(errors[`items.${index}.quantity`])}
              badPrice={Boolean(errors[`items.${index}.unitCost`])}
              onQuantity={(quantity) => change(row.key, { quantity })}
              onPrice={(unitCost) => change(row.key, { unitCost })}
              onRemove={() => setRows((all) => all.filter((r) => r.key !== row.key))}
            />
          ))}
        </ItemList>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Discount (৳)" name="discount" errors={errors.discount}>
              {(p) => <Input {...p} inputMode="decimal" placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value)} />}
            </Field>
            <Field label="Transport and other cost (৳)" name="otherCost" errors={errors.otherCost} hint="Billed by the supplier; added to the cost of the goods.">
              {(p) => <Input {...p} inputMode="decimal" placeholder="0" value={otherCost} onChange={(e) => setOtherCost(e.target.value)} />}
            </Field>
          </div>
          <PaidNow accounts={accounts} total={total} verb="Paid" errors={errors} />
          <Field label="Note" name="note" errors={errors.note}>
            {(p) => <Textarea {...p} rows={2} maxLength={500} />}
          </Field>
        </div>
        <FormTotals
          rows={[
            ["Goods", subtotal],
            ["Discount", -money(discount)],
            ["Other cost", money(otherCost)],
            ["Total", total],
          ]}
        />
      </div>
      <FormMessage state={state} />
      <SubmitButton pending={pending} pendingText="Saving…" disabled={pending || rows.length === 0}>
        Save purchase
      </SubmitButton>
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// New invoice
// ─────────────────────────────────────────────────────────────────────────────

type InvoiceRow = { key: number; product: ProductChoice | null; description: string; quantity: string; unitPrice: string };

export function InvoiceForm({ products, accounts, customers, customerId, today }: { products: ProductChoice[]; accounts: AccountChoice[]; customers: PartyChoice[]; customerId: string; today: string }) {
  const { state, pending, formProps } = useActionForm<ActionResult>(createInvoiceAction);
  const errors = errorsOf(state);
  const [customer, setCustomer] = useState(customerId);
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [discount, setDiscount] = useState("");
  const [delivery, setDelivery] = useState("");
  const change = (key: number, patch: Partial<InvoiceRow>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const subtotal = rows.reduce((sum, r) => sum + count(r.quantity) * money(r.unitPrice), 0);
  const total = Math.max(subtotal - money(discount), 0) + money(delivery);

  const add = (product: ProductChoice | null) =>
    setRows((all) => {
      const same = product && all.find((r) => r.product?.variantId === product.variantId);
      if (same) return all.map((r) => (r === same ? { ...r, quantity: String(count(r.quantity) + 1) } : r));
      return [...all, { key: nextKey(all), product, description: product?.label ?? "", quantity: "1", unitPrice: product ? minorToInput(product.price) : "" }];
    });

  return (
    <form {...formProps} className="space-y-6" noValidate>
      <FormKey />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Date" name="date" required errors={errors.date}>
          {(p) => <Input {...p} type="date" max={today} defaultValue={today} />}
        </Field>
        <Field label="Customer" name="partyId" errors={errors.partyId}>
          {(p) => (
            <Select {...p} value={customer} onChange={(e) => setCustomer(e.target.value)}>
              <option value="">New or walk-in customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.phone ? ` (${c.phone})` : ""}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {customer ? null : (
          <>
            <Field label="Customer's name" name="customerName" errors={errors.customerName}>
              {(p) => <Input {...p} maxLength={120} placeholder="Walk-in customer" />}
            </Field>
            <Field label="Mobile number" name="customerPhone" errors={errors.customerPhone} hint="Needed when money stays due.">
              {(p) => <Input {...p} type="tel" maxLength={20} placeholder="01XXXXXXXXX" />}
            </Field>
            <Field label="Address" name="customerAddress" errors={errors.customerAddress} className="sm:col-span-2">
              {(p) => <Input {...p} maxLength={300} />}
            </Field>
          </>
        )}
      </div>

      <div className="space-y-3">
        <ProductPicker products={products} onPick={add} note={(p) => `${p.stock} in stock · ${formatBDT(p.price)}`} />
        <input
          type="hidden"
          name="items"
          value={JSON.stringify(rows.map((r) => ({ variantId: r.product?.variantId ?? null, description: r.description, quantity: r.quantity, unitPrice: r.unitPrice })))}
        />
        <ItemList priceLabel="Price of one" empty="Find a product above to add it to this invoice.">
          {rows.map((row, index) => {
            const short = row.product !== null && count(row.quantity) > row.product.stock;
            return (
              <ItemRow
                key={row.key}
                index={index}
                title={
                  row.product ? (
                    <span className="block truncate text-sm font-medium">{row.product.label}</span>
                  ) : (
                    <Input aria-label={`Description, line ${index + 1}`} aria-invalid={Boolean(errors[`items.${index}.description`])} placeholder="Describe the item or service" maxLength={200} value={row.description} onChange={(e) => change(row.key, { description: e.target.value })} />
                  )
                }
                subtitle={
                  row.product ? <span className={cn("block text-xs", short ? "text-danger" : "text-muted")}>{short ? `Only ${row.product.stock} in stock` : `${row.product.sku} · ${row.product.stock} in stock`}</span> : null
                }
                quantity={row.quantity}
                price={row.unitPrice}
                priceLabel="Price of one"
                badQuantity={short || Boolean(errors[`items.${index}.quantity`])}
                badPrice={Boolean(errors[`items.${index}.unitPrice`])}
                onQuantity={(quantity) => change(row.key, { quantity })}
                onPrice={(unitPrice) => change(row.key, { unitPrice })}
                onRemove={() => setRows((all) => all.filter((r) => r.key !== row.key))}
              />
            );
          })}
        </ItemList>
        <Button variant="outline" size="sm" onClick={() => add(null)}>
          <Plus className="h-4 w-4" /> Add something that is not a product
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Discount (৳)" name="discount" errors={errors.discount}>
              {(p) => <Input {...p} inputMode="decimal" placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value)} />}
            </Field>
            <Field label="Delivery charge (৳)" name="deliveryCharge" errors={errors.deliveryCharge}>
              {(p) => <Input {...p} inputMode="decimal" placeholder="0" value={delivery} onChange={(e) => setDelivery(e.target.value)} />}
            </Field>
          </div>
          <PaidNow accounts={accounts} total={total} verb="Received" errors={errors} />
          <Field label="Note" name="note" errors={errors.note} hint="Printed on the invoice.">
            {(p) => <Textarea {...p} rows={2} maxLength={500} />}
          </Field>
        </div>
        <FormTotals
          rows={[
            ["Items", subtotal],
            ["Discount", -money(discount)],
            ["Delivery", money(delivery)],
            ["Total", total],
          ]}
        />
      </div>
      <FormMessage state={state} />
      <SubmitButton pending={pending} pendingText="Saving…" disabled={pending || rows.length === 0}>
        Save invoice
      </SubmitButton>
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Later payments and returns
// ─────────────────────────────────────────────────────────────────────────────

/** Settle what is open on a purchase or invoice; `due` below zero means money comes back. */
export function SettlementForm({ kind, id, due, accounts, today }: { kind: "purchase" | "invoice"; id: string; due: number; accounts: AccountChoice[]; today: string }) {
  const { state, pending, formProps } = useActionForm<ActionResult>(kind === "purchase" ? settlePurchaseAction : settleInvoiceAction);
  const errors = errorsOf(state);
  const incoming = (kind === "invoice") === due > 0;
  return (
    <form {...formProps} className="space-y-4" noValidate>
      <input type="hidden" name="id" value={id} />
      <FormKey />
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
        <Field label="Amount (৳)" name="settle-amount" required errors={errors.amount}>
          {(p) => <Input {...p} name="amount" inputMode="decimal" defaultValue={minorToInput(Math.abs(due))} />}
        </Field>
        <Field label={incoming ? "Received in" : "Paid from"} name="settle-account" required errors={errors.moneyAccountId}>
          {(p) => <MoneyAccountSelect accounts={accounts} id={p.id} name="moneyAccountId" invalid={p["aria-invalid"]} />}
        </Field>
        <Field label="Date" name="settle-date" required errors={errors.date}>
          {(p) => <Input {...p} name="date" type="date" max={today} defaultValue={today} />}
        </Field>
        <Field label="Reference" name="settle-reference" errors={errors.reference}>
          {(p) => <Input {...p} name="reference" maxLength={120} placeholder="Transaction number" />}
        </Field>
      </div>
      <SubmitButton pending={pending} pendingText="Saving…">
        {incoming ? "Receive money" : "Pay"}
      </SubmitButton>
    </form>
  );
}

export function GoodsReturnForm({ kind, id, items, today }: { kind: "purchase" | "invoice"; id: string; items: { id: string; label: string; left: number }[]; today: string }) {
  const { state, pending, formProps } = useActionForm<ActionResult>(kind === "purchase" ? returnPurchaseAction : returnInvoiceAction);
  const errors = errorsOf(state);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const entered = items.flatMap((item) => {
    const quantity = (quantities[item.id] ?? "").trim();
    return quantity && quantity !== "0" ? [{ itemId: item.id, quantity }] : [];
  });
  return (
    <form {...formProps} className="space-y-4" noValidate>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="items" value={JSON.stringify(entered)} />
      <FormKey />
      <FormMessage state={state} />
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0">{item.label}</span>
            <span className="grid shrink-0 grid-cols-[4.5rem_auto] items-center gap-2">
              <Input aria-label={`How many of ${item.label}`} inputMode="numeric" placeholder="0" value={quantities[item.id] ?? ""} onChange={(e) => setQuantities((all) => ({ ...all, [item.id]: e.target.value }))} />
              <span className="text-muted">of {item.left}</span>
            </span>
          </li>
        ))}
      </ul>
      {kind === "invoice" ? <Checkbox name="restock" defaultChecked label="Put them back in stock" description="Leave this off when the goods are damaged." /> : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
        <Field label="Date" name="return-date" required errors={errors.date}>
          {(p) => <Input {...p} name="date" type="date" max={today} defaultValue={today} />}
        </Field>
        <Field label="Note" name="return-note" errors={errors.note}>
          {(p) => <Input {...p} name="note" maxLength={300} />}
        </Field>
      </div>
      <SubmitButton pending={pending} pendingText="Saving…" variant="outline" disabled={pending || entered.length === 0}>
        {kind === "purchase" ? "Return to supplier" : "Take back"}
      </SubmitButton>
    </form>
  );
}
