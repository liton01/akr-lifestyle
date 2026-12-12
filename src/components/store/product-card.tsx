import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Price } from "@/components/ui/price";
import { cn } from "@/lib/utils";
import type { ProductCardData } from "@/server/services/storefront";
import { QuickAddButton } from "./add-to-cart";
import { CardMedia } from "./card-media";

/** Small uppercase tag over the product photo. Fixed colours, so it reads the same in both themes. */
function CardTag({ tone, children }: { tone: "gold" | "dark" | "light"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase leading-none tracking-[0.12em] shadow-sm",
        tone === "gold" && "bg-gradient-to-r from-gold-light to-gold text-onyx",
        tone === "dark" && "bg-onyx/90 text-pearl backdrop-blur-sm",
        tone === "light" && "bg-pearl/95 text-onyx ring-1 ring-onyx/5 backdrop-blur-sm",
      )}
    >
      {children}
    </span>
  );
}

export function ProductCard({ product, priority, autoplayDelayMs }: { product: ProductCardData; priority?: boolean; autoplayDelayMs?: number }) {
  const href = `/product/${product.slug}`;
  const onSale = Boolean(product.price.discountLabel) || product.price.savingsPercent > 0;
  return (
    <article className="group relative flex h-full flex-col rounded-2xl border border-line/80 bg-white p-2 transition-[transform,box-shadow,border-color] duration-300 ease-out hover:-translate-y-1 hover:border-gold/50 hover:shadow-[var(--shadow-lift)] motion-reduce:hover:translate-y-0 sm:p-2.5">
      <CardMedia href={href} name={product.name} images={product.images} priority={priority} autoplayDelayMs={autoplayDelayMs} raiseDots={!product.inStock}>
        <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-col items-start gap-1.5 sm:left-3 sm:top-3">
          {onSale ? (
            <CardTag tone="gold">
              {product.price.discountLabel && product.price.discountLabel !== "Sale" ? product.price.discountLabel : `-${product.price.savingsPercent}%`}
            </CardTag>
          ) : null}
          {product.isNewArrival ? <CardTag tone="light">New</CardTag> : null}
          {product.isBestSeller ? <CardTag tone="dark">Best seller</CardTag> : null}
        </div>
        {!product.inStock ? (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-lg bg-pearl/90 py-2 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-onyx backdrop-blur-sm">
            Out of stock
          </div>
        ) : null}
      </CardMedia>

      <div className="flex flex-1 flex-col px-1.5 pb-1 pt-3.5 sm:px-2">
        {product.brandName ? <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.18em] text-gold-dark">{product.brandName}</p> : null}
        <h3 className="mt-1.5 line-clamp-2 font-sans text-[14.5px] font-medium leading-snug text-ink sm:text-[15px]">
          <Link href={href} className="transition-colors hover:text-gold-deep">
            {product.name}
          </Link>
        </h3>
        <div className="mt-2.5">
          <Price amount={product.price.finalPrice} compareAt={product.price.displayCompareAt} from={product.priceFrom} />
        </div>
        {product.lowStock ? (
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-warning">
            <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />
            Only a few left
          </p>
        ) : null}
        <div className="mt-auto pt-4">
          {product.quickAddVariantId ? (
            <QuickAddButton variantId={product.quickAddVariantId} productName={product.name} />
          ) : (
            <Link
              href={href}
              className="group/opt inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-ivory/60 text-sm font-medium text-ink transition-colors duration-200 hover:border-ink hover:bg-ink hover:text-ivory"
            >
              {product.inStock ? "Choose options" : "View details"}
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover/opt:translate-x-0.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({ products, priorityCount = 0, sixColumns = false }: { products: ProductCardData[]; priorityCount?: number; sixColumns?: boolean }) {
  return (
    <ul className={`grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 ${sixColumns ? "xl:grid-cols-6 xl:gap-4" : "xl:grid-cols-4"}`}>
      {products.map((product, index) => (
        <li key={product.id}>
          {/* Stagger autoplay along each row, so the images change in a gentle wave rather than all at once. */}
          <ProductCard product={product} priority={index < priorityCount} autoplayDelayMs={(index % 4) * 800} />
        </li>
      ))}
    </ul>
  );
}

export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="rounded-2xl border border-line/80 p-2 sm:p-2.5">
          <div className="skeleton aspect-square w-full rounded-xl" />
          <div className="space-y-2.5 px-1.5 pb-1 pt-4 sm:px-2">
            <div className="skeleton h-3 w-1/3" />
            <div className="skeleton h-4 w-4/5" />
            <div className="skeleton h-4 w-1/4" />
            <div className="skeleton !mt-5 h-10 w-full rounded-lg" />
          </div>
        </li>
      ))}
    </ul>
  );
}
