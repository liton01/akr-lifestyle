"use client";

import { AlertCircle, Check, Headset, Loader2, Package, RotateCcw, ShoppingBag, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import type {
  AssistantProduct,
  MyOrdersResult,
  OrderDetails,
  OrderDetailsResult,
  ProductDetails,
  ProductDetailsResult,
  ReturnStatusResult,
  SearchProductsResult,
  AssistantStock,
} from "@/lib/assistant/types";
import type { ChatMessage } from "@/lib/live-chat";
import { cn } from "@/lib/utils";

/** Called when the customer follows a link in the chat (the panel closes on small screens). */
type OnNavigate = () => void;

/** True when the message has something worth drawing (text, a tool step or a hand-over to the team). */
export function hasVisibleContent(message: ChatMessage) {
  return message.parts.some((part) => (part.type === "text" && part.text.trim() !== "") || part.type === "data-handoff" || part.type.startsWith("tool-"));
}

// ─── Small helpers ───────────────────────────────────────────────────────────

function taka(amount: number) {
  return `৳${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function humanize(value: string) {
  const text = value.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function errorOf(output: unknown): string | null {
  if (output && typeof output === "object" && "error" in output) {
    const error = (output as { error?: unknown }).error;
    return typeof error === "string" ? error : "Something went wrong.";
  }
  return null;
}

function inputValue(input: unknown, key: string) {
  if (input && typeof input === "object" && key in input) {
    const value = (input as Record<string, unknown>)[key];
    return typeof value === "string" ? value : undefined;
  }
  return undefined;
}

// ─── Text: paragraphs, bullet lists, **bold** and `code` ─────────────────────

function renderInline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((chunk, i) => {
    if (chunk.startsWith("**") && chunk.endsWith("**") && chunk.length > 4) {
      return (
        <strong key={i} className="font-semibold">
          {chunk.slice(2, -2)}
        </strong>
      );
    }
    if (chunk.startsWith("`") && chunk.endsWith("`") && chunk.length > 2) {
      return (
        <code key={i} className="rounded bg-ivory-dark px-1 py-0.5 font-mono text-[0.85em]">
          {chunk.slice(1, -1)}
        </code>
      );
    }
    return chunk;
  });
}

function FormattedText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const lines = paragraph;
    blocks.push(
      <p key={blocks.length}>
        {lines.map((line, i) => (
          <span key={i}>
            {i > 0 && <br />}
            {renderInline(line)}
          </span>
        ))}
      </p>,
    );
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    const { ordered, items } = list;
    const ListTag = ordered ? "ol" : "ul";
    blocks.push(
      <ListTag key={blocks.length} className={cn("space-y-1 pl-5 marker:text-gold-dark", ordered ? "list-decimal" : "list-disc")}>
        {items.map((item, i) => (
          <li key={i} className="pl-0.5">
            {renderInline(item)}
          </li>
        ))}
      </ListTag>,
    );
    list = null;
  };

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]!);
    } else if (line.trim() === "") {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraph.push(line.replace(/^#{1,6}\s+/, ""));
    }
  }
  flushParagraph();
  flushList();
  return <div className="space-y-2 break-words">{blocks}</div>;
}

// ─── Shared pieces ───────────────────────────────────────────────────────────

type Tone = "neutral" | "success" | "danger" | "warning" | "info" | "pending";

const toneClasses: Record<Tone, string> = {
  neutral: "border-line bg-ivory text-charcoal",
  success: "border-success/25 bg-success/10 text-success",
  danger: "border-danger/25 bg-danger/10 text-danger",
  warning: "border-warning/30 bg-warning/10 text-warning",
  info: "border-info/25 bg-info/10 text-info",
  pending: "border-gold/30 bg-gold/10 text-gold-deep",
};

function StatusPill({ tone, icon, children }: { tone: Tone; icon: ReactNode; children: ReactNode }) {
  return (
    <div className={cn("flex w-fit items-center gap-2 rounded-full border px-3 py-1 text-[13px] font-medium", toneClasses[tone])}>
      {icon}
      <span>{children}</span>
    </div>
  );
}

function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={cn("inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold", toneClasses[tone])}>{children}</span>;
}

function Pending({ children }: { children: ReactNode }) {
  return (
    <StatusPill tone="pending" icon={<Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}>
      {children}
    </StatusPill>
  );
}

function Failed({ children }: { children: ReactNode }) {
  return (
    <StatusPill tone="danger" icon={<AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />}>
      {children}
    </StatusPill>
  );
}

/** Product photos are shot on warm ivory, so thumbnails keep that backdrop in dark mode too. */
function Thumb({ src, alt, size = 56 }: { src: string | null; alt: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-pearl text-gold-deep" style={{ width: size, height: size }}>
      {src && !broken ? (
        <Image src={src} alt={alt} fill sizes={`${size * 2}px`} className="object-cover" onError={() => setBroken(true)} />
      ) : (
        <ShoppingBag className="h-1/2 w-1/2 opacity-70" aria-hidden="true" />
      )}
    </span>
  );
}

function StockBadge({ stock }: { stock: AssistantStock }) {
  if (stock.status === "out") return <Badge tone="danger">Out of stock</Badge>;
  if (stock.status === "low") return <Badge tone="warning">{stock.left ? `Only ${stock.left} left` : "Low stock"}</Badge>;
  return <Badge tone="success">In stock</Badge>;
}

function PriceLine({ price, compareAtPrice, discountLabel, priceFrom = false }: Pick<AssistantProduct, "price" | "compareAtPrice" | "discountLabel"> & { priceFrom?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="text-[15px] font-semibold tabular-nums text-ink">
        {priceFrom && <span className="mr-1 text-xs font-normal text-muted">from</span>}
        {taka(price)}
      </span>
      {compareAtPrice !== null && <span className="text-xs tabular-nums text-muted line-through">{taka(compareAtPrice)}</span>}
      {discountLabel && <Badge tone="danger">{discountLabel}</Badge>}
    </div>
  );
}

const cardClass = "overflow-hidden rounded-xl border border-line bg-white";

// ─── Products ────────────────────────────────────────────────────────────────

function ProductRow({ product, onNavigate }: { product: AssistantProduct; onNavigate: OnNavigate }) {
  const meta = [product.brand, product.category].filter(Boolean).join(" · ");
  return (
    <Link
      href={product.url}
      onClick={onNavigate}
      className="group flex items-center gap-3 rounded-xl border border-line bg-white p-2 transition-colors hover:border-gold/60"
    >
      <Thumb src={product.imageUrl} alt={product.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink group-hover:text-gold-deep">{product.name}</p>
        {meta && <p className="truncate text-xs text-muted">{meta}</p>}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5">
          <PriceLine price={product.price} compareAtPrice={product.compareAtPrice} discountLabel={product.discountLabel} priceFrom={product.priceFrom} />
          <StockBadge stock={product.stock} />
        </div>
      </div>
    </Link>
  );
}

function ProductList({ result, onNavigate }: { result: SearchProductsResult; onNavigate: OnNavigate }) {
  if (result.products.length === 0) {
    return (
      <StatusPill tone="neutral" icon={<X className="h-3.5 w-3.5" aria-hidden="true" />}>
        No matching products{result.query ? ` for “${result.query}”` : ""}
      </StatusPill>
    );
  }
  return (
    <div className="space-y-2">
      {result.products.map((product) => (
        <ProductRow key={product.slug} product={product} onNavigate={onNavigate} />
      ))}
    </div>
  );
}

function ProductDetailCard({ product, onNavigate }: { product: ProductDetails; onNavigate: OnNavigate }) {
  return (
    <div className={cardClass}>
      <Link href={product.url} onClick={onNavigate} className="group flex items-start gap-3 p-3">
        <Thumb src={product.imageUrl} alt={product.name} size={76} />
        <div className="min-w-0 flex-1">
          {(product.isBestSeller || product.isNewArrival) && (
            <div className="mb-1 flex flex-wrap gap-1.5">
              {product.isBestSeller && <Badge tone="warning">Best seller</Badge>}
              {product.isNewArrival && <Badge tone="info">New</Badge>}
            </div>
          )}
          <p className="text-sm font-semibold text-ink group-hover:text-gold-deep">{product.name}</p>
          <p className="text-xs text-muted">{[product.brand, product.productType].filter(Boolean).join(" · ")}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <PriceLine price={product.price} compareAtPrice={product.compareAtPrice} discountLabel={product.discountLabel} priceFrom={product.priceFrom} />
            <StockBadge stock={product.stock} />
          </div>
        </div>
      </Link>

      {product.specifications.length > 0 && (
        <dl className="grid gap-y-1 border-t border-line px-3 py-2.5 text-xs">
          {product.specifications.slice(0, 5).map((spec) => (
            <div key={spec.label} className="flex gap-2">
              <dt className="w-24 shrink-0 text-muted">{spec.label}</dt>
              <dd className="font-medium text-ink">{spec.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {product.variants.length > 0 && (
        <div className="border-t border-line px-3 py-2.5">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Options</p>
          <ul className="space-y-1.5">
            {product.variants.map((variant) => (
              <li key={variant.sku} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate font-medium text-ink">{variant.name}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="font-semibold tabular-nums">{taka(variant.price)}</span>
                  <StockBadge stock={variant.stock} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ─── Orders ──────────────────────────────────────────────────────────────────

const STEPS = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED"];
const STEP_LABELS: Record<string, string> = { PENDING: "Placed", CONFIRMED: "Confirmed", PROCESSING: "Processing", PACKED: "Packed", SHIPPED: "Shipped", DELIVERED: "Delivered" };
const orderTone: Record<string, Tone> = {
  PENDING: "warning",
  CONFIRMED: "info",
  PROCESSING: "info",
  PACKED: "info",
  SHIPPED: "info",
  DELIVERED: "success",
  CANCELLED: "danger",
  RETURNED: "neutral",
};
const paymentTone: Record<string, Tone> = { PAID: "success", PENDING: "warning", FAILED: "danger", PARTIALLY_REFUNDED: "neutral", REFUNDED: "neutral" };
const returnTone: Record<string, Tone> = { REQUESTED: "warning", APPROVED: "info", REJECTED: "danger", RECEIVED: "info", CLOSED: "success" };

function OrderProgress({ status }: { status: string }) {
  const current = STEPS.indexOf(status);
  if (current === -1) return null;
  return (
    <ol className="flex items-start">
      {STEPS.map((step, i) => {
        const done = i <= current;
        return (
          <li key={step} className="relative flex flex-1 flex-col items-center gap-1">
            {i > 0 && <span className={cn("absolute right-1/2 top-2.5 h-0.5 w-full -translate-y-1/2", done ? "bg-gold" : "bg-line")} />}
            <span
              className={cn(
                "relative z-10 flex h-5 w-5 items-center justify-center rounded-full border-2",
                done ? "border-gold bg-gold text-onyx" : "border-line bg-white text-transparent",
                i === current && "ring-4 ring-gold/20",
              )}
            >
              <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
            </span>
            <span className={cn("text-center text-[10px] leading-tight", done ? "font-medium text-ink" : "text-muted")}>{STEP_LABELS[step]}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ReturnEligibility({ status, canRequestReturn, until }: { status: string; canRequestReturn: boolean; until: string | null }) {
  if (status !== "DELIVERED" || !until) return null;
  return (
    <div className={cn("flex items-center gap-2 border-t px-3 py-2 text-xs", canRequestReturn ? "border-success/20 bg-success/5 text-success" : "border-line text-muted")}>
      <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {canRequestReturn ? `Return can be requested until ${until} (My Account → Orders)` : `Return window closed on ${until}`}
    </div>
  );
}

function OrderList({ result, onNavigate }: { result: MyOrdersResult; onNavigate: OnNavigate }) {
  if (result.orders.length === 0) {
    return (
      <StatusPill tone="neutral" icon={<Package className="h-3.5 w-3.5" aria-hidden="true" />}>
        No orders in your account yet
      </StatusPill>
    );
  }
  return (
    <div className="space-y-2">
      {result.orders.map((order) => (
        <Link key={order.orderNumber} href={order.url} onClick={onNavigate} className="group flex items-center gap-3 rounded-xl border border-line bg-white p-2 transition-colors hover:border-gold/60">
          <Thumb src={order.imageUrl} alt={order.firstItem ?? order.orderNumber} size={44} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate font-mono text-xs font-semibold text-ink group-hover:text-gold-deep">{order.orderNumber}</p>
              <Badge tone={orderTone[order.status] ?? "neutral"}>{humanize(order.status)}</Badge>
            </div>
            <p className="truncate text-[11px] text-muted">
              {order.placedAt} · {order.itemCount} {order.itemCount === 1 ? "item" : "items"} · {taka(order.total)}
            </p>
          </div>
        </Link>
      ))}
    </div>
  );
}

function OrderCard({ order, onNavigate }: { order: OrderDetails; onNavigate: OnNavigate }) {
  const ended = order.status === "CANCELLED" || order.status === "RETURNED";
  return (
    <div className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-2 px-3 pt-3">
        <Link href={order.url} onClick={onNavigate} className="group flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gold/15 text-gold-deep">
            <Package className="h-5 w-5" aria-hidden="true" />
          </span>
          <span>
            <span className="block font-mono text-sm font-semibold text-ink group-hover:text-gold-deep">{order.orderNumber}</span>
            <span className="block text-xs text-muted">Placed {order.placedAt}</span>
          </span>
        </Link>
        <Badge tone={orderTone[order.status] ?? "neutral"}>{humanize(order.status)}</Badge>
      </div>

      <div className="px-3 py-3">
        {ended ? (
          <div className={cn("rounded-lg border px-3 py-2 text-xs", toneClasses[order.status === "CANCELLED" ? "danger" : "neutral"])}>
            {order.status === "CANCELLED"
              ? `Cancelled${order.cancelledAt ? ` on ${order.cancelledAt}` : ""}${order.cancelReason ? ` · ${order.cancelReason}` : ""}`
              : "This order was returned."}
          </div>
        ) : (
          <OrderProgress status={order.status} />
        )}
      </div>

      <ul className="space-y-2 border-t border-line px-3 py-2.5">
        {order.items.map((item, i) => (
          <li key={i} className="flex items-center gap-2.5">
            <Thumb src={item.imageUrl} alt={item.name} size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-ink">{item.name}</p>
              <p className="text-[11px] text-muted">{[item.variant, `${item.quantity} × ${taka(item.unitPrice)}`].filter(Boolean).join(" · ")}</p>
            </div>
            <span className="text-xs font-semibold tabular-nums">{taka(item.lineTotal)}</span>
          </li>
        ))}
      </ul>

      <dl className="space-y-1 border-t border-line px-3 py-2.5 text-xs">
        <div className="flex justify-between">
          <dt className="text-muted">Subtotal</dt>
          <dd className="tabular-nums">{taka(order.subtotal)}</dd>
        </div>
        {order.discount > 0 && (
          <div className="flex justify-between">
            <dt className="text-muted">Discount</dt>
            <dd className="tabular-nums text-success">−{taka(order.discount)}</dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt className="text-muted">Delivery ({order.district})</dt>
          <dd className="tabular-nums">{order.deliveryFee > 0 ? taka(order.deliveryFee) : "Free"}</dd>
        </div>
        <div className="flex justify-between pt-1 text-sm font-semibold text-ink">
          <dt>Total</dt>
          <dd className="tabular-nums">{taka(order.total)}</dd>
        </div>
        <div className="flex items-center justify-between pt-1">
          <dt className="text-muted">{order.paymentMethod}</dt>
          <dd>
            <Badge tone={paymentTone[order.paymentStatus] ?? "neutral"}>{humanize(order.paymentStatus)}</Badge>
          </dd>
        </div>
        {order.refundedAmount > 0 && (
          <div className="flex justify-between">
            <dt className="text-muted">Refunded</dt>
            <dd className="tabular-nums">{taka(order.refundedAmount)}</dd>
          </div>
        )}
      </dl>

      {(order.courierName || order.trackingNumber) && (
        <div className="border-t border-line px-3 py-2.5 text-xs">
          <span className="text-muted">Courier: </span>
          <span className="font-medium">{order.courierName ?? "—"}</span>
          {order.trackingNumber && (
            <>
              <span className="text-muted"> · Tracking </span>
              <span className="font-mono font-medium">{order.trackingNumber}</span>
            </>
          )}
        </div>
      )}

      <ReturnEligibility status={order.status} canRequestReturn={order.canRequestReturn} until={order.returnEligibleUntil} />
    </div>
  );
}

function ReturnsCard({ result }: { result: Extract<ReturnStatusResult, { found: true }> }) {
  return (
    <div className={cardClass}>
      <div className="flex items-center gap-2.5 px-3 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gold/15 text-gold-deep">
          <RotateCcw className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <p className="text-sm font-semibold text-ink">Returns</p>
          <p className="font-mono text-xs text-muted">{result.orderNumber}</p>
        </div>
      </div>
      {result.returns.length === 0 ? (
        <p className="border-t border-line px-3 py-2.5 text-xs text-muted">No return requests for this order yet.</p>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {result.returns.map((r) => (
            <li key={r.returnNumber} className="space-y-1.5 px-3 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold">{r.returnNumber}</span>
                <Badge tone={returnTone[r.status] ?? "neutral"}>{humanize(r.status)}</Badge>
              </div>
              <p className="text-muted">
                Requested {r.requestedAt} · {r.reason}
              </p>
              {r.items.length > 0 && <p>{r.items.map((i) => `${i.quantity} × ${i.name}${i.variant ? ` (${i.variant})` : ""}`).join(", ")}</p>}
              {r.refunds.map((f, i) => (
                <p key={i} className="text-success">
                  Refund {taka(f.amount)} via {f.method} · {humanize(f.status)}
                  {f.completedAt ? ` · ${f.completedAt}` : ""}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
      <ReturnEligibility status={result.orderStatus} canRequestReturn={result.canRequestReturn} until={result.returnEligibleUntil} />
    </div>
  );
}

// ─── Message parts ───────────────────────────────────────────────────────────

/** Products that also get a full details card in this message, so search results don't repeat them. */
function detailedSlugs(message: ChatMessage) {
  const slugs = new Set<string>();
  for (const part of message.parts) {
    if (part.type === "tool-getProductDetails" && "state" in part && part.state === "output-available") {
      const result = part.output as ProductDetailsResult;
      if (result?.found) slugs.add(result.product.slug);
    }
  }
  return slugs;
}

export function AssistantMessage({ message, onNavigate }: { message: ChatMessage; onNavigate: OnNavigate }) {
  const detailed = detailedSlugs(message);
  return message.parts.map((part, index) => {
    if (part.type === "text") {
      if (!part.text.trim()) return null;
      return message.role === "user" ? (
        <p key={index} className="whitespace-pre-wrap break-words">
          {part.text}
        </p>
      ) : (
        <FormattedText key={index} text={part.text} />
      );
    }
    if (part.type === "data-handoff") {
      return (
        <div key={index} className="flex items-start gap-2.5 rounded-xl border border-gold/30 bg-gold/10 px-3 py-2.5">
          <Headset className="mt-0.5 h-4 w-4 shrink-0 text-gold-deep" aria-hidden="true" />
          <div className="min-w-0 text-[13px] leading-5">
            <p className="font-semibold text-gold-deep">Sent to our team</p>
            <p className="break-words text-charcoal">{part.data.question}</p>
          </div>
        </div>
      );
    }
    if (!part.type.startsWith("tool-") || !("state" in part)) return null;

    if (part.state === "output-error") return <Failed key={index}>Something went wrong. Please try again.</Failed>;
    const ready = part.state === "output-available";
    const output = ready ? part.output : undefined;
    const error = ready ? errorOf(output) : null;
    if (error) return <Failed key={index}>{error}</Failed>;

    switch (part.type) {
      case "tool-searchProducts": {
        if (!ready) {
          const q = inputValue(part.input, "query");
          return <Pending key={index}>Searching products{q ? ` for “${q}”` : ""}…</Pending>;
        }
        const result = output as SearchProductsResult;
        const products = result.products.filter((p) => !detailed.has(p.slug));
        if (result.products.length > 0 && products.length === 0) return null;
        return <ProductList key={index} result={{ ...result, products }} onNavigate={onNavigate} />;
      }
      case "tool-getProductDetails": {
        if (!ready) return <Pending key={index}>Loading product details…</Pending>;
        const result = output as ProductDetailsResult;
        return result.found ? <ProductDetailCard key={index} product={result.product} onNavigate={onNavigate} /> : null;
      }
      case "tool-listMyOrders": {
        if (!ready) return <Pending key={index}>Checking your orders…</Pending>;
        return <OrderList key={index} result={output as MyOrdersResult} onNavigate={onNavigate} />;
      }
      case "tool-getOrderDetails": {
        if (!ready) {
          const n = inputValue(part.input, "orderNumber");
          return <Pending key={index}>Looking up order{n ? ` ${n.toUpperCase()}` : ""}…</Pending>;
        }
        const result = output as OrderDetailsResult;
        return result.found ? <OrderCard key={index} order={result.order} onNavigate={onNavigate} /> : null;
      }
      case "tool-getReturnStatus": {
        if (!ready) return <Pending key={index}>Checking returns…</Pending>;
        const result = output as ReturnStatusResult;
        return result.found ? <ReturnsCard key={index} result={result} /> : null;
      }
      case "tool-getStoreInfo":
        return ready ? (
          <StatusPill key={index} tone="success" icon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}>
            Checked store policies
          </StatusPill>
        ) : (
          <Pending key={index}>Checking store policies…</Pending>
        );
      case "tool-sendToTeam":
        // Once sent, the "Sent to our team" card takes over.
        return ready ? null : <Pending key={index}>Passing this to our team…</Pending>;
      default:
        return null;
    }
  });
}
