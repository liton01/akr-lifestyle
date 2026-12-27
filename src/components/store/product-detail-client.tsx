"use client";

import { Check, Minus, Play, Plus, ShoppingBag, Zap } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { Badge } from "@/components/ui/feedback";
import { SubmitButton } from "@/components/ui/client";
import { Price } from "@/components/ui/price";
import type { ActionResult } from "@/lib/action-result";
import { cn } from "@/lib/utils";
import { addToCartAction } from "@/server/actions/cart";
import type { ProductDetailVariant } from "@/server/services/storefront";

const thumbClass = (selected: boolean) =>
  cn(
    "relative block h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-ivory transition-colors sm:h-20 sm:w-20",
    selected ? "border-gold-dark shadow-sm" : "border-transparent opacity-75 hover:border-line hover:opacity-100",
  );

/**
 * Main photo with a strip of thumbnails: down the left side on larger screens, under the photo
 * on phones. The product video comes last in the strip, and its file is requested only once the
 * shopper opens it. The strip never grows past the photo: extra photos scroll, the video stays put.
 */
export function ProductGallery({ images, video, name }: { images: { url: string; alt: string }[]; video?: { url: string; posterUrl: string | null } | null; name: string }) {
  const [active, setActive] = useState<number | "video">(0);
  const [videoFailed, setVideoFailed] = useState(false);
  const current = active === "video" ? undefined : images[active];
  const showStrip = images.length > 1 || Boolean(video);
  return (
    <div className="relative flex flex-col-reverse gap-3 sm:block">
      {showStrip ? (
        <div className="flex gap-2 sm:absolute sm:inset-y-0 sm:left-0 sm:w-20 sm:flex-col">
          <ul className="flex min-h-0 min-w-0 gap-2 overflow-auto [scrollbar-width:none] sm:flex-col [&::-webkit-scrollbar]:hidden" aria-label="Product images">
            {images.map((image, index) => (
              <li key={image.url}>
                <button type="button" onClick={() => setActive(index)} aria-label={`Show image ${index + 1} of ${images.length}`} aria-pressed={index === active} className={thumbClass(index === active)}>
                  <Image src={image.url} alt="" width={80} height={80} className="h-full w-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
          {video ? (
            <button
              type="button"
              onClick={() => {
                setVideoFailed(false);
                setActive("video");
              }}
              aria-label="Play product video"
              aria-pressed={active === "video"}
              className={cn(thumbClass(active === "video"), "opacity-100")}
            >
              {video.posterUrl ? <Image src={video.posterUrl} alt="" width={80} height={80} className="h-full w-full object-cover" /> : null}
              <span className="absolute inset-0 grid place-items-center bg-ink/35">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-white/95 text-ink shadow-sm">
                  <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                </span>
              </span>
            </button>
          ) : null}
        </div>
      ) : null}
      <div className={cn("relative aspect-square overflow-hidden rounded-3xl border border-line/70 bg-ivory", showStrip && "sm:ml-[5.75rem]")}>
        {current ? (
          <Image src={current.url} alt={current.alt || name} fill priority sizes="(min-width: 1024px) 45vw, 100vw" className="object-cover" />
        ) : null}
        {active === "video" && video ? (
          videoFailed ? (
            <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted" role="alert">
              This video could not be played. Please check your connection and try again.
            </p>
          ) : (
            <video
              src={video.url}
              poster={video.posterUrl ?? undefined}
              controls
              autoPlay
              playsInline
              aria-label={`${name} video`}
              onError={() => setVideoFailed(true)}
              className="absolute inset-0 h-full w-full bg-ink object-contain"
            />
          )
        ) : null}
      </div>
    </div>
  );
}

type Attribute = {
  id: string;
  name: string;
  displayType: "TEXT" | "COLOR";
  values: { id: string; value: string; colorHex: string | null }[];
};

export function VariantPurchase({
  productName,
  attributes,
  variants,
  maxPerLine,
}: {
  productName: string;
  attributes: Attribute[];
  variants: ProductDetailVariant[];
  maxPerLine: number;
}) {
  const initial = variants.find((v) => v.stock > 0) ?? variants[0]!;
  const [selection, setSelection] = useState<Record<string, string>>(initial.options);
  const [quantity, setQuantity] = useState(1);
  const [state, action] = useActionState<ActionResult | null, FormData>(addToCartAction, null);

  const variant = useMemo(
    () => variants.find((v) => attributes.every((a) => v.options[a.id] === selection[a.id])) ?? null,
    [variants, attributes, selection],
  );
  const maxQuantity = variant ? Math.max(0, Math.min(variant.stock, maxPerLine)) : 0;
  const safeQuantity = Math.min(Math.max(quantity, 1), Math.max(maxQuantity, 1));

  const isValueAvailable = (attributeId: string, valueId: string) =>
    variants.some((v) => v.options[attributeId] === valueId && v.stock > 0 && attributes.every((a) => a.id === attributeId || v.options[a.id] === selection[a.id]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        {variant ? <Price amount={variant.price.finalPrice} compareAt={variant.price.displayCompareAt} size="lg" /> : <span className="text-muted">Unavailable</span>}
        {variant && variant.price.savingsPercent > 0 ? (
          <Badge tone="solid">
            {variant.price.discountLabel && variant.price.discountLabel !== "Sale" ? variant.price.discountLabel : `Save ${variant.price.savingsPercent}%`}
          </Badge>
        ) : null}
      </div>

      {attributes.map((attribute) => (
        <fieldset key={attribute.id}>
          <legend className="text-sm font-semibold text-ink">
            {attribute.name}:{" "}
            <span className="font-normal text-muted">{attribute.values.find((v) => v.id === selection[attribute.id])?.value ?? "Select"}</span>
          </legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {attribute.values.map((value) => {
              const selected = selection[attribute.id] === value.id;
              const available = isValueAvailable(attribute.id, value.id);
              return (
                <button
                  key={value.id}
                  type="button"
                  onClick={() => setSelection((s) => ({ ...s, [attribute.id]: value.id }))}
                  aria-pressed={selected}
                  aria-label={`${attribute.name}: ${value.value}${available ? "" : " (out of stock)"}`}
                  className={cn(
                    "relative inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-full border px-4 text-sm transition-colors",
                    selected ? "border-ink bg-ink text-ivory shadow-sm" : "border-line bg-white hover:border-ink",
                    !available && "text-muted line-through decoration-muted/70",
                  )}
                >
                  {attribute.displayType === "COLOR" && value.colorHex ? (
                    <span className="h-4 w-4 rounded-full border border-black/10" style={{ backgroundColor: value.colorHex }} aria-hidden="true" />
                  ) : null}
                  {value.value}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}

      <p className="text-sm" aria-live="polite">
        {!variant ? (
          <span className="text-danger">This combination is not available.</span>
        ) : variant.stock <= 0 ? (
          <span className="font-medium text-danger">Out of stock</span>
        ) : variant.stockState === "low" ? (
          <span className="font-medium text-warning">Only {variant.stock} left in stock</span>
        ) : (
          <span className="inline-flex items-center gap-1 font-medium text-success">
            <Check className="h-4 w-4" aria-hidden="true" /> In stock
          </span>
        )}
        {variant ? <span className="ml-3 text-xs text-muted">SKU {variant.sku}</span> : null}
      </p>

      <form action={action} className="space-y-4">
        <input type="hidden" name="variantId" value={variant?.id ?? ""} />
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex h-12 items-center overflow-hidden rounded-lg border border-line bg-white" role="group" aria-label="Quantity">
            <button
              type="button"
              className="grid h-full w-11 place-items-center transition-colors hover:bg-ivory disabled:opacity-40"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              disabled={safeQuantity <= 1}
              aria-label="Decrease quantity"
            >
              <Minus className="h-4 w-4" />
            </button>
            <input
              name="quantity"
              value={safeQuantity}
              onChange={(e) => setQuantity(Number.parseInt(e.target.value, 10) || 1)}
              inputMode="numeric"
              className="h-full w-12 border-x border-line bg-transparent text-center text-sm font-semibold tabular-nums focus:outline-none"
              aria-label="Quantity"
            />
            <button
              type="button"
              className="grid h-full w-11 place-items-center transition-colors hover:bg-ivory disabled:opacity-40"
              onClick={() => setQuantity((q) => Math.min(maxQuantity || 1, q + 1))}
              disabled={safeQuantity >= maxQuantity}
              aria-label="Increase quantity"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <SubmitButton size="lg" className="flex-1" disabled={!variant || variant.stock <= 0} pendingText="Adding…">
            <ShoppingBag className="h-4 w-4" /> Add to cart
          </SubmitButton>
        </div>
        <SubmitButton name="buyNow" value="1" variant="gold" size="lg" className="w-full" disabled={!variant || variant.stock <= 0}>
          <Zap className="h-4 w-4" /> Buy now
        </SubmitButton>
        <div role="status" aria-live="polite" className="min-h-5 text-sm">
          {state?.ok ? (
            <span className="text-success">
              {productName} was added to your cart.{" "}
              <Link href="/cart" className="font-medium underline underline-offset-4">
                View cart
              </Link>
            </span>
          ) : state && !state.ok ? (
            <span className="text-danger">{state.message}</span>
          ) : null}
        </div>
      </form>
    </div>
  );
}
