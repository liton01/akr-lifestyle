"use client";

import { ArrowRight, ChevronDown, Sparkles } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import { cn } from "@/lib/utils";
import type { NavCategory } from "./header";

/** Category links: uppercase and letter-spaced on wide screens, with a gold underline that draws in on hover. */
const navLinkClass =
  "relative inline-flex items-center gap-1 whitespace-nowrap py-1 font-medium text-ivory/75 transition-colors hover:text-gold xl:text-[13px] xl:uppercase xl:tracking-[0.1em] " +
  "after:absolute after:inset-x-0 after:-bottom-0.5 after:h-[1.5px] after:origin-left after:scale-x-0 after:bg-gold after:transition-transform after:duration-300 " +
  "hover:after:scale-x-100 focus-visible:after:scale-x-100";
const shopAllItemClass = "flex h-full items-center border-r border-ivory/15 pr-5 xl:pr-7";
const offersClass =
  "inline-flex h-8 items-center gap-1.5 rounded-full bg-gradient-to-r from-gold-light via-gold to-gold-dark px-4 text-[13px] font-semibold text-onyx shadow-[0_6px_16px_-8px_rgb(125_101_53/0.9)] transition hover:brightness-105";

const MORE = "__more";
/** Categories shown before the bar has been measured in the browser; the rest wait in "More". */
const FIRST_PAINT_LIMIT = 4;

/**
 * Desktop category bar. A category's dropdown opens on hover or keyboard focus and closes when
 * the pointer or focus leaves, on Escape, and as soon as any link inside it is clicked — so it
 * never lingers over the page you just opened. The open state is tied to the current path, so
 * any navigation also closes it.
 *
 * The bar shows as many categories as fit on one line at the current width; the others move
 * into a "More" menu, so adding categories in Admin never pushes the bar off-screen.
 */
export function MainNav({ nav }: { nav: NavCategory[] }) {
  const pathname = usePathname();
  const [openState, setOpenState] = useState<{ slug: string; path: string } | null>(null);
  const openSlug = openState?.path === pathname ? openState.slug : null;
  const open = (slug: string) => setOpenState({ slug, path: pathname });
  const close = () => setOpenState(null);

  const listRef = useRef<HTMLUListElement>(null);
  const measureRef = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState<number | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    const measure = measureRef.current;
    if (!list || !measure) return;
    const compute = () => {
      const style = getComputedStyle(list);
      const gap = parseFloat(style.columnGap) || 0;
      // A few pixels of slack absorb sub-pixel rounding, so the last item never wraps or clips.
      const available = list.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 8;
      // The measuring row holds: Shop all, Brands, Offers, More, then every category.
      const [shopAll = 0, brands = 0, offers = 0, more = 0, ...categories] = Array.from(measure.children, (el) => el.getBoundingClientRect().width);
      const fixed = shopAll + brands + offers;
      const everything = fixed + categories.reduce((sum, w) => sum + w, 0) + gap * (categories.length + 2);
      if (everything <= available) {
        setFit(categories.length);
        return;
      }
      let used = fixed + more + gap * 3;
      let count = 0;
      for (const width of categories) {
        if (used + width + gap > available) break;
        used += width + gap;
        count += 1;
      }
      setFit(count);
    };
    // Fires once straight away, then whenever the bar's width or the label widths change
    // (window resize, breakpoint type changes, web fonts finishing loading).
    const observer = new ResizeObserver(compute);
    observer.observe(list);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [nav]);

  const limit = fit ?? (nav.length > FIRST_PAINT_LIMIT ? FIRST_PAINT_LIMIT : nav.length);
  const shown = nav.slice(0, limit);
  const overflow = nav.slice(limit);
  const moreOpen = openSlug === MORE;

  const itemHandlers = (slug: string, hasPanel: boolean, isOpen: boolean) => ({
    onPointerEnter: (event: { pointerType: string }) => {
      if (hasPanel && event.pointerType === "mouse") open(slug);
    },
    onPointerLeave: (event: { pointerType: string }) => {
      if (event.pointerType === "mouse") close();
    },
    onFocus: () => {
      if (hasPanel) open(slug);
    },
    onBlur: (event: FocusEvent<HTMLLIElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close();
    },
    onKeyDown: (event: KeyboardEvent<HTMLLIElement>) => {
      if (event.key === "Escape" && isOpen) {
        close();
        event.currentTarget.querySelector<HTMLElement>("a, button")?.focus();
      }
    },
    onClick: (event: MouseEvent<HTMLLIElement>) => {
      if ((event.target as HTMLElement).closest("a")) close();
    },
  });

  return (
    <nav aria-label="Main" className="relative hidden border-t border-ivory/10 bg-ink lg:block">
      <ul ref={listRef} className="container-page flex h-12 items-center gap-5 text-sm xl:gap-7">
        {/* "Shop all" leads the bar in the same type as the categories, set apart by a gold diamond and a hairline. */}
        <li className={shopAllItemClass}>
          <Link href="/shop" className={cn(navLinkClass, "gap-2.5 font-semibold text-ivory")}>
            <span className="h-[7px] w-[7px] rotate-45 bg-gradient-to-br from-gold-light to-gold-dark" aria-hidden="true" />
            Shop all
          </Link>
        </li>
        {shown.map((category) => {
          const hasPanel = category.children.length > 0;
          const isOpen = hasPanel && openSlug === category.slug;
          return (
            <li key={category.slug} className="flex h-full items-center" {...itemHandlers(category.slug, hasPanel, isOpen)}>
              <Link
                href={`/category/${category.slug}`}
                className={cn(navLinkClass, isOpen && "text-gold after:scale-x-100")}
                aria-haspopup={hasPanel ? "true" : undefined}
                aria-expanded={hasPanel ? isOpen : undefined}
              >
                {category.name}
                {hasPanel ? (
                  <ChevronDown className={cn("h-3.5 w-3.5 text-ivory/40 transition-transform duration-300", isOpen && "rotate-180 text-gold")} aria-hidden="true" />
                ) : null}
              </Link>
              {hasPanel ? <MegaPanel category={category} open={isOpen} /> : null}
            </li>
          );
        })}
        {overflow.length ? (
          <li className="relative flex h-full items-center" {...itemHandlers(MORE, true, moreOpen)}>
            <button
              type="button"
              className={cn(navLinkClass, "cursor-pointer", moreOpen && "text-gold after:scale-x-100")}
              aria-haspopup="true"
              aria-expanded={moreOpen}
              onClick={() => open(MORE)}
            >
              More
              <ChevronDown className={cn("h-3.5 w-3.5 text-ivory/40 transition-transform duration-300", moreOpen && "rotate-180 text-gold")} aria-hidden="true" />
            </button>
            <MorePanel categories={overflow} open={moreOpen} />
          </li>
        ) : null}
        <li>
          <Link href="/brands" className={navLinkClass}>
            Brands
          </Link>
        </li>
        <li className="ml-auto">
          <Link href="/offers" className={offersClass}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Offers
          </Link>
        </li>
      </ul>

      {/* Invisible copy of every label, used only to measure how many categories fit. The
          zero-height clipping wrapper keeps it from widening the page. */}
      <div aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden">
        <ul ref={measureRef} className="flex w-max items-center text-sm">
          <li className={shopAllItemClass}>
            <span className={cn(navLinkClass, "gap-2.5 font-semibold")}>
              <span className="h-[7px] w-[7px]" />
              Shop all
            </span>
          </li>
          <li>
            <span className={navLinkClass}>Brands</span>
          </li>
          <li>
            <span className={offersClass}>
              <Sparkles className="h-3.5 w-3.5" />
              Offers
            </span>
          </li>
          <li>
            <span className={navLinkClass}>
              More
              <ChevronDown className="h-3.5 w-3.5" />
            </span>
          </li>
          {nav.map((category) => (
            <li key={category.slug}>
              <span className={navLinkClass}>
                {category.name}
                {category.children.length ? <ChevronDown className="h-3.5 w-3.5" /> : null}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}

/** Dropdown under "More": the categories that did not fit on the bar, each with its sub-categories. */
function MorePanel({ categories, open }: { categories: NavCategory[]; open: boolean }) {
  return (
    <div
      className={cn(
        "absolute right-0 top-full z-50 w-72 transition-[opacity,transform,visibility] duration-200",
        open ? "visible translate-y-0 opacity-100" : "pointer-events-none invisible translate-y-1 opacity-0",
      )}
    >
      <ul className="max-h-[70vh] overflow-y-auto rounded-b-2xl border border-ivory/10 bg-ink p-3 text-ivory shadow-[0_24px_48px_-24px_rgb(23_23_23/0.65)] [scrollbar-width:thin]">
        {categories.map((category) => (
          <li key={category.slug} className="py-0.5">
            <Link
              href={`/category/${category.slug}`}
              className="group/link flex items-center justify-between rounded-lg px-3 py-2 text-[15px] font-medium text-ivory/90 transition-colors hover:bg-ivory/10 hover:text-ivory"
            >
              {category.name}
              <ArrowRight className="h-4 w-4 text-gold-dark opacity-60 transition group-hover/link:translate-x-0.5 group-hover/link:opacity-100" aria-hidden="true" />
            </Link>
            {category.children.length ? (
              <ul className="mb-1.5 ml-3 border-l border-ivory/10 pl-2">
                {category.children.map((child) => (
                  <li key={child.slug}>
                    <Link href={`/category/${child.slug}`} className="block rounded-md px-2 py-1.5 text-sm text-ivory/60 transition-colors hover:text-gold">
                      {child.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Full-width dropdown for a top-level category, anchored to the nav bar so it never runs off-screen. */
function MegaPanel({ category, open }: { category: NavCategory; open: boolean }) {
  const count = category.children.length;
  return (
    <div
      className={cn(
        "absolute inset-x-0 top-full z-50 transition-[opacity,transform,visibility] duration-200",
        open ? "visible translate-y-0 opacity-100" : "pointer-events-none invisible translate-y-1 opacity-0",
      )}
    >
      <div className="border-y border-ivory/10 bg-ink text-ivory shadow-[0_24px_48px_-24px_rgb(23_23_23/0.65)]">
        <div className="container-page grid grid-cols-12 gap-8 py-8">
          <div className="col-span-3">
            <p className="eyebrow">Collection</p>
            <p className="mt-2 font-display text-3xl font-semibold leading-tight text-ivory">{category.name}</p>
            <p className="mt-2 text-sm leading-6 text-ivory/60">
              Browse {count} {count === 1 ? "range" : "ranges"} in {category.name.toLowerCase()}.
            </p>
            <Link
              href={`/category/${category.slug}`}
              className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-gold transition-colors hover:text-gold-light"
            >
              View all {category.name}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <ul className="col-span-6 grid grid-cols-2 content-start gap-x-6 gap-y-1 border-l border-ivory/10 pl-8">
            {category.children.map((child) => (
              <li key={child.slug}>
                <Link
                  href={`/category/${child.slug}`}
                  className="group/link flex items-center justify-between rounded-lg px-3 py-2.5 text-[15px] text-ivory/80 transition-colors hover:bg-ivory/10 hover:text-ivory"
                >
                  {child.name}
                  <ArrowRight
                    className="h-4 w-4 -translate-x-1 text-gold-dark opacity-0 transition duration-200 group-hover/link:translate-x-0 group-hover/link:opacity-100"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href={`/category/${category.slug}?sort=newest`}
            className="theme-light group/feature relative col-span-3 flex min-h-44 flex-col justify-end overflow-hidden rounded-2xl bg-ink p-6 text-ivory"
          >
            {/* Decorative gold rings, echoing the hero artwork. */}
            <span className="absolute -right-10 -top-10 h-40 w-40 rounded-full border border-gold/30" aria-hidden="true" />
            <span className="absolute -right-2 -top-2 h-24 w-24 rounded-full border border-gold/50 transition-transform duration-500 group-hover/feature:scale-110" aria-hidden="true" />
            <span className="absolute inset-0 bg-[radial-gradient(circle_at_85%_15%,rgb(198_166_107/0.28),transparent_55%)]" aria-hidden="true" />
            <span className="relative text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">Just landed</span>
            <span className="relative mt-1 font-display text-2xl font-semibold leading-tight">New in {category.name}</span>
            <span className="relative mt-3 inline-flex items-center gap-1.5 text-sm text-ivory/80 transition-colors group-hover/feature:text-gold">
              Shop the latest
              <ArrowRight className="h-4 w-4 transition-transform group-hover/feature:translate-x-0.5" aria-hidden="true" />
            </span>
          </Link>
        </div>
      </div>
    </div>
  );
}
