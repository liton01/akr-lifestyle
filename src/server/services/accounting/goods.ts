import type { Prisma } from "@prisma/client";
import { ValidationError } from "@/lib/errors";
import { fromMinor, mulDivRound, toMinorOrNull } from "@/lib/money";
import type { Db, Tx } from "@/server/db";

/** What purchases and invoices need to know about the products on them. */

const variantSelect = {
  id: true,
  sku: true,
  name: true,
  isDefault: true,
  costPrice: true,
  product: { select: { id: true, name: true, costPrice: true } },
} satisfies Prisma.ProductVariantSelect;

export type GoodsVariant = {
  id: string;
  sku: string;
  productId: string;
  productName: string;
  /** null for products without options. */
  variantName: string | null;
  /** Current cost price in poisha. */
  cost: number | null;
  /** Products without options keep their cost on the product, as the product form does. */
  costOnProduct: boolean;
};

export async function loadVariants(tx: Tx, ids: string[]): Promise<Map<string, GoodsVariant>> {
  const unique = [...new Set(ids)];
  const rows = await tx.productVariant.findMany({ where: { id: { in: unique } }, select: variantSelect });
  if (rows.length !== unique.length) throw new ValidationError("One of the products no longer exists. Remove it and try again.");
  return new Map(
    rows.map((v) => [
      v.id,
      {
        id: v.id,
        sku: v.sku,
        productId: v.product.id,
        productName: v.product.name,
        variantName: v.isDefault ? null : v.name,
        cost: toMinorOrNull(v.costPrice ?? v.product.costPrice),
        costOnProduct: v.isDefault && v.costPrice === null,
      },
    ]),
  );
}

export async function setCost(tx: Tx, variant: GoodsVariant, cost: number | null) {
  const costPrice = cost === null ? null : fromMinor(cost);
  if (variant.costOnProduct) await tx.product.update({ where: { id: variant.productId }, data: { costPrice } });
  else await tx.productVariant.update({ where: { id: variant.id }, data: { costPrice } });
  variant.cost = cost;
}

/** Average cost after adding `quantity` units worth `value` to the units already in stock. */
export function averageCost(stock: number, cost: number | null, quantity: number, value: number): number {
  if (stock <= 0 || cost === null) return mulDivRound(value, 1, quantity);
  return mulDivRound(stock * cost + value, 1, stock + quantity);
}

/**
 * Value of `quantity` more returned units of a line, after `alreadyReturned`. Rounded on the running
 * total, so returning a line bit by bit adds up to exactly its value.
 */
export function returnValue(lineValue: number, lineQuantity: number, alreadyReturned: number, quantity: number): number {
  return mulDivRound(lineValue, alreadyReturned + quantity, lineQuantity) - mulDivRound(lineValue, alreadyReturned, lineQuantity);
}

/** The same order in every transaction, so two documents with the same products cannot wait for each other. */
export function inLockOrder<T extends { variantId: string | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.variantId ?? "").localeCompare(b.variantId ?? ""));
}

export type ProductChoice = { variantId: string; label: string; sku: string; price: number; cost: number | null; stock: number };

/** Every product variant that can be put on a purchase or invoice. */
export async function productChoices(db: Db): Promise<ProductChoice[]> {
  const rows = await db.productVariant.findMany({
    where: { isActive: true, product: { status: { not: "ARCHIVED" } } },
    orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }],
    select: { ...variantSelect, price: true, inventory: { select: { quantity: true } }, product: { select: { ...variantSelect.product.select, price: true } } },
  });
  return rows.map((v) => ({
    variantId: v.id,
    label: v.isDefault ? v.product.name : `${v.product.name} (${v.name})`,
    sku: v.sku,
    price: toMinorOrNull(v.price ?? v.product.price)!,
    cost: toMinorOrNull(v.costPrice ?? v.product.costPrice),
    stock: v.inventory?.quantity ?? 0,
  }));
}
