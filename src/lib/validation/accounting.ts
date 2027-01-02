import { z } from "zod";
import { bdPhoneSchema, idSchema, intSchema, moneySchema, optionalEmailSchema, optionalIdSchema, optionalMoneySchema, optionalTextSchema } from "./common";

/** "YYYY-MM-DD" → that calendar day at UTC midnight, which is how accounting dates are stored. */
export const accountingDateSchema = z.string().transform((value, ctx) => {
  const date = new Date(`${value.trim()}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim()) || Number.isNaN(date.getTime()) || date.getUTCFullYear() < 2000) {
    ctx.addIssue({ code: "custom", message: "Enter a valid date." });
    return z.NEVER;
  }
  // 14 hours ahead of UTC is the earliest time zone on earth, so "today" is accepted everywhere.
  if (date.getTime() > Date.now() + 14 * 3_600_000) {
    ctx.addIssue({ code: "custom", message: "The date cannot be in the future." });
    return z.NEVER;
  }
  return date;
});

const positiveMoneySchema = moneySchema.refine((value) => value > 0, { message: "Enter an amount above zero." });
const keySchema = z.string().uuid("Refresh the page and try again.");
const quantitySchema = intSchema(1, 1_000_000);
const optionalBdPhoneSchema = z
  .union([z.literal(""), z.null(), z.undefined(), bdPhoneSchema])
  .transform((value) => value || null)
  .default(null);

/** Rows typed into a form arrive as one JSON field. */
function jsonRows<T extends z.ZodTypeAny>(row: T, message: string, max = 200) {
  return z
    .union([z.string(), z.array(z.unknown())])
    .transform((value, ctx) => {
      if (Array.isArray(value)) return value;
      try {
        return JSON.parse(value) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "Refresh the page and try again." });
        return z.NEVER;
      }
    })
    .pipe(z.array(row).min(1, message).max(max, `Use at most ${max} rows.`));
}

const voucherBase = {
  date: accountingDateSchema,
  narration: optionalTextSchema(500),
  reference: optionalTextSchema(120),
  idempotencyKey: keySchema,
};

const moneyVoucher = {
  ...voucherBase,
  moneyAccountId: idSchema,
  lines: jsonRows(z.object({ accountId: idSchema, partyId: optionalIdSchema, amount: positiveMoneySchema, memo: optionalTextSchema(200) }), "Add at least one line."),
};

export const voucherSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("PAYMENT"), ...moneyVoucher }),
  z.object({ type: z.literal("RECEIPT"), ...moneyVoucher }),
  z.object({ type: z.literal("CONTRA"), ...voucherBase, fromAccountId: idSchema, toAccountId: idSchema, amount: positiveMoneySchema }),
  z.object({
    type: z.literal("JOURNAL"),
    ...voucherBase,
    lines: jsonRows(
      z.object({ accountId: idSchema, partyId: optionalIdSchema, debit: optionalMoneySchema, credit: optionalMoneySchema, memo: optionalTextSchema(200) }),
      "Add at least two lines.",
    ),
  }),
]);

export const voidSchema = z.object({ id: idSchema, reason: z.string().trim().min(3, "Say why it is being voided.").max(300) });

export const accountSchema = z.object({
  id: optionalIdSchema,
  code: z.string().trim().regex(/^\d{3,6}$/, "Use a number of 3 to 6 digits."),
  name: z.string().trim().min(2, "Enter a name.").max(80),
  type: z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]),
  isMoney: z
    .union([z.string(), z.boolean(), z.undefined(), z.null()])
    .transform((value) => value === "on" || value === true)
    .default(false),
  description: optionalTextSchema(200),
});

export const partySchema = z.object({
  id: optionalIdSchema,
  type: z.enum(["SUPPLIER", "CUSTOMER"]),
  name: z.string().trim().min(2, "Enter a name.").max(120),
  phone: optionalTextSchema(30),
  email: optionalEmailSchema,
  address: optionalTextSchema(300),
  note: optionalTextSchema(500),
  /** Only used when the party is created. */
  openingBalance: optionalMoneySchema,
});

const paidNow = { paidAmount: optionalMoneySchema, moneyAccountId: optionalIdSchema };

export const purchaseSchema = z.object({
  date: accountingDateSchema,
  partyId: optionalIdSchema,
  newPartyName: optionalTextSchema(120),
  newPartyPhone: optionalTextSchema(30),
  supplierInvoiceNo: optionalTextSchema(60),
  items: jsonRows(z.object({ variantId: idSchema, quantity: quantitySchema, unitCost: moneySchema }), "Add at least one product."),
  discount: optionalMoneySchema,
  otherCost: optionalMoneySchema,
  note: optionalTextSchema(500),
  ...paidNow,
  idempotencyKey: keySchema,
});

export const invoiceSchema = z.object({
  date: accountingDateSchema,
  partyId: optionalIdSchema,
  customerName: optionalTextSchema(120),
  customerPhone: optionalBdPhoneSchema,
  customerAddress: optionalTextSchema(300),
  items: jsonRows(
    z.object({
      variantId: optionalIdSchema,
      description: z.string().trim().min(1, "Describe the item.").max(200),
      quantity: quantitySchema,
      unitPrice: moneySchema,
    }),
    "Add at least one item.",
  ),
  discount: optionalMoneySchema,
  deliveryCharge: optionalMoneySchema,
  note: optionalTextSchema(500),
  ...paidNow,
  idempotencyKey: keySchema,
});

/** Paying a purchase, receiving money for an invoice, or settling the money due back on either. */
export const settlementSchema = z.object({
  id: idSchema,
  date: accountingDateSchema,
  amount: positiveMoneySchema,
  moneyAccountId: idSchema,
  reference: optionalTextSchema(120),
  idempotencyKey: keySchema,
});

export const goodsReturnSchema = z.object({
  id: idSchema,
  date: accountingDateSchema,
  items: jsonRows(z.object({ itemId: idSchema, quantity: quantitySchema }), "Enter how many are coming back."),
  restock: z
    .union([z.string(), z.boolean(), z.undefined(), z.null()])
    .transform((value) => value === "on" || value === true)
    .default(false),
  note: optionalTextSchema(300),
  idempotencyKey: keySchema,
});

export const openingSchema = z.object({
  date: accountingDateSchema,
  amounts: z.array(z.object({ accountId: idSchema, amount: moneySchema })).max(200),
});

export const stockMatchSchema = z.object({ reason: z.enum(["OPENING", "ADJUSTMENT"]) });
