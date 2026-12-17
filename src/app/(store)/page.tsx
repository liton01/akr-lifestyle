import { ArrowRight, Baby, BadgeCheck, Banknote, Briefcase, Handbag, RotateCcw, ShoppingBag, Truck, Wallet } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { HeroSlider } from "@/components/store/hero-slider";
import { ProductGrid } from "@/components/store/product-card";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getActiveBrands, getCategoryIndex, getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { getActiveBanners } from "@/server/services/promotions";
import { getProductCards } from "@/server/services/storefront";
import { loadPricingContext } from "@/server/services/pricing";

const TRUST_ICONS = [BadgeCheck, Truck, Banknote, RotateCcw];
/** Homepage category tiles. Each shows its category's photo (Admin → Categories) or the icon if it has none. */
const CATEGORY_SHORTCUTS = [
  { label: "Handbags", slug: "handbags", Icon: Handbag },
  { label: "Shoulder Bags", slug: "shoulder-bags", Icon: ShoppingBag },
  { label: "Crossbody Bags", slug: "crossbody-bags", Icon: Handbag },
  { label: "Tote Bags", slug: "tote-bags", Icon: Briefcase },
  { label: "Wallets & Clutches", slug: "wallets-clutches", Icon: Wallet },
  { label: "Kids' Clothing", slug: "kids-clothing", Icon: Baby },
];

/** Vertical rhythm between homepage sections. */
const SECTION = "container-page pt-16 lg:pt-24";

export default async function HomePage() {
  const [settings, brands, ctx, categoryIndex] = await Promise.all([getSettings(), getActiveBrands(), loadPricingContext(prisma), getCategoryIndex()]);
  // Tiles for categories that are missing or switched off are left out.
  const categoryTiles = CATEGORY_SHORTCUTS.flatMap((tile) => {
    const category = categoryIndex.bySlug.get(tile.slug);
    return category?.isActive ? [{ ...tile, href: `/category/${category.slug}`, imageUrl: category.imageUrl }] : [];
  });
  const [featured, newArrivals, bestSellers, promoBanners, stripBanners, heroSlides] = await Promise.all([
    getProductCards(prisma, { isFeatured: true }, 8, [{ updatedAt: "desc" }], ctx),
    getProductCards(prisma, { isNewArrival: true }, 8, [{ publishedAt: { sort: "desc", nulls: "last" } }], ctx),
    getProductCards(prisma, {}, 8, [{ isBestSeller: "desc" }, { soldCount: "desc" }], ctx),
    getActiveBanners(prisma, "HOME_PROMO"),
    getActiveBanners(prisma, "HOME_STRIP"),
    getActiveBanners(prisma, "HOME_HERO"),
  ]);
  const { homepage } = settings;
  const sidePromos = promoBanners.slice(0, 2);

  return (
    <>
      {heroSlides.length ? (
        <div className="container-page pt-4 sm:pt-6">
          <h1 className="sr-only">
            {settings.general.storeName} — {settings.general.slogan}
          </h1>
          {/* Hero slider beside the first two promo banners (stacked on large screens). */}
          <div className={cn("grid gap-3 sm:gap-4", sidePromos.length > 0 && "lg:grid-cols-[minmax(0,2.35fr)_minmax(0,1fr)]")}>
            <HeroSlider
              slides={heroSlides.map((b) => ({
                id: b.id,
                eyebrow: b.eyebrow,
                title: b.title,
                subtitle: b.subtitle,
                imageUrl: b.imageUrl,
                mobileImageUrl: b.mobileImageUrl,
                linkUrl: b.linkUrl,
                ctaLabel: b.ctaLabel,
                secondaryCtaLabel: b.secondaryCtaLabel,
                secondaryLinkUrl: b.secondaryLinkUrl,
                textTone: b.textTone,
              }))}
            />
            {sidePromos.length ? (
              <section aria-label="Promotions" className={cn("grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-1", sidePromos.length > 1 ? "lg:grid-rows-2" : "lg:grid-rows-1")}>
                {sidePromos.map((banner) => (
                  <SidePromo key={banner.id} banner={banner} />
                ))}
              </section>
            ) : null}
          </div>
        </div>
      ) : (
        <section className="theme-light relative overflow-hidden bg-ink text-ivory">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_80%_at_80%_40%,rgb(198_166_107/0.16),transparent_70%)]" aria-hidden="true" />
          <div className="container-page relative grid items-center gap-10 py-16 md:grid-cols-2 md:py-20 lg:min-h-[620px] lg:py-24">
            <div className="relative z-10">
              {homepage.heroEyebrow ? <p className="eyebrow-rule text-gold">{homepage.heroEyebrow}</p> : null}
              <h1 className="mt-5 max-w-2xl text-5xl font-semibold leading-[1.02] tracking-[-0.035em] text-ivory sm:text-6xl lg:text-7xl">{homepage.heroTitle}</h1>
              {homepage.heroSubtitle ? <p className="mt-6 max-w-xl text-base leading-7 text-ivory/75 sm:text-lg sm:leading-8">{homepage.heroSubtitle}</p> : null}
              <p className="mt-6 font-display text-xl italic text-gold">{settings.general.slogan}</p>
              <div className="mt-9 flex flex-wrap gap-3">
                {homepage.heroPrimaryCtaLabel && homepage.heroPrimaryCtaHref ? (
                  <ButtonLink href={homepage.heroPrimaryCtaHref} variant="gold" size="lg">
                    {homepage.heroPrimaryCtaLabel}
                    <ArrowRight className="h-4 w-4" />
                  </ButtonLink>
                ) : null}
                {homepage.heroSecondaryCtaLabel && homepage.heroSecondaryCtaHref ? (
                  <ButtonLink href={homepage.heroSecondaryCtaHref} variant="outlineLight" size="lg">
                    {homepage.heroSecondaryCtaLabel}
                  </ButtonLink>
                ) : null}
              </div>
            </div>
            {homepage.heroImageUrl ? (
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl ring-1 ring-ivory/10 md:aspect-[5/4]">
                <Image src={homepage.heroImageUrl} alt="" fill priority sizes="(min-width: 768px) 50vw, 100vw" className="object-cover" />
              </div>
            ) : null}
          </div>
        </section>
      )}

      {homepage.trustPoints.length ? (
        <section aria-label="Why shop with us" className="container-page pt-3 sm:pt-4">
          <ul className="grid grid-cols-2 gap-x-4 gap-y-5 rounded-2xl border border-line bg-white px-5 py-5 shadow-sm lg:grid-cols-4 lg:gap-0 lg:p-0">
            {homepage.trustPoints.map((point, index) => {
              const Icon = TRUST_ICONS[index % TRUST_ICONS.length]!;
              return (
                <li key={point.title} className="flex items-center gap-3 sm:gap-4 lg:border-l lg:border-line lg:px-6 lg:py-5 lg:first:border-l-0">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ivory text-gold-deep ring-1 ring-gold/30 sm:h-12 sm:w-12">
                    <Icon className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{point.title}</p>
                    <p className="mt-0.5 hidden text-xs leading-5 text-muted sm:block">{point.text}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {categoryTiles.length ? (
        <section aria-labelledby="categories-heading" className={SECTION}>
          <SectionHeading id="categories-heading" eyebrow="Explore" title="Shop by category" href="/shop" linkLabel="Shop all" />
          <ul className="mt-8 grid grid-cols-3 gap-3 sm:gap-4 lg:grid-cols-6">
            {categoryTiles.map(({ label, href, imageUrl, Icon }) => (
              <li key={label}>
                <Link
                  href={href}
                  className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line/80 bg-white p-1.5 text-center transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:border-gold/60 hover:shadow-[var(--shadow-lift)] motion-reduce:hover:translate-y-0 sm:p-2"
                >
                  {/* Product photos are shot on warm ivory, so the tile keeps that backdrop in dark mode too. */}
                  <span className="relative block aspect-square overflow-hidden rounded-xl bg-pearl">
                    {imageUrl ? (
                      <Image
                        src={imageUrl}
                        alt=""
                        fill
                        sizes="(min-width: 1024px) 15vw, 30vw"
                        className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.06]"
                      />
                    ) : (
                      <span className="grid h-full place-items-center text-gold-deep">
                        <Icon className="h-8 w-8" strokeWidth={1.3} aria-hidden="true" />
                      </span>
                    )}
                  </span>
                  <span className="flex flex-1 flex-col items-center justify-center px-1 pb-1.5 pt-3">
                    <span className="text-[13px] font-semibold leading-tight text-ink sm:text-sm">{label}</span>
                    <span className="mt-1 hidden items-center gap-1 text-xs text-muted transition-colors group-hover:text-gold-deep sm:inline-flex">
                      Shop now <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!heroSlides.length && promoBanners.length ? (
        <section className={SECTION} aria-label="Promotions">
          <SectionHeading eyebrow="Featured collections" title="The AKR collection" href="/shop" linkLabel="Explore all" />
          <ul className="mt-8 grid gap-4 md:grid-cols-5">
            {promoBanners.slice(0, 2).map((banner, index) => (
              <li key={banner.id} className={index === 0 ? "md:col-span-3" : "md:col-span-2"}>
                <PromoTile banner={banner} featured={index === 0} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {featured.length ? (
        <section className={SECTION}>
          <SectionHeading eyebrow="Curated" title={homepage.featuredTitle || "Featured"} href="/shop?sort=featured" linkLabel="View all" />
          <div className="mt-8">
            <ProductGrid products={featured} />
          </div>
        </section>
      ) : null}

      {newArrivals.length ? (
        <section className={SECTION}>
          <SectionHeading eyebrow="Just in" title={homepage.newArrivalsTitle || "New arrivals"} href="/shop?sort=newest" linkLabel="View all" />
          <div className="mt-8">
            <ProductGrid products={newArrivals} />
          </div>
        </section>
      ) : null}

      {stripBanners[0] ? (
        <section className={SECTION} aria-label={stripBanners[0].title}>
          <StripBanner banner={stripBanners[0]} />
        </section>
      ) : null}

      {bestSellers.length ? (
        <section className={SECTION}>
          <SectionHeading eyebrow="Customer favourites" title={homepage.bestSellersTitle || "Best sellers"} href="/shop?sort=popular" linkLabel="View all" />
          <div className="mt-8">
            <ProductGrid products={bestSellers.slice(0, 6)} sixColumns />
          </div>
        </section>
      ) : null}

      {brands.length ? (
        <section aria-labelledby="brands-heading" className={SECTION}>
          <div className="relative overflow-hidden rounded-3xl border border-line bg-ivory/60 px-5 py-12 sm:px-10 lg:py-16">
            {/* Decorative gold rings, echoing the hero artwork. */}
            <span className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full border border-gold/25" aria-hidden="true" />
            <span className="pointer-events-none absolute -right-4 -top-4 h-32 w-32 rounded-full border border-gold/35" aria-hidden="true" />
            <span className="pointer-events-none absolute -bottom-20 -left-20 h-56 w-56 rounded-full border border-gold/20" aria-hidden="true" />
            <div className="relative text-center">
              <p className="eyebrow inline-flex items-center gap-3 before:h-px before:w-8 before:bg-gold/60 before:content-[''] after:h-px after:w-8 after:bg-gold/60 after:content-['']">
                Our brands
              </p>
              <h2 id="brands-heading" className="mt-3 text-[2rem] font-semibold leading-tight sm:text-[2.6rem]">
                Shop by brand
              </h2>
            </div>
            <ul className="relative mt-10 flex flex-wrap justify-center gap-3">
              {brands.map((brand) => (
                <li key={brand.id} className="w-[calc(50%-0.375rem)] sm:w-56">
                  <Link
                    href={`/brand/${brand.slug}`}
                    className="flex h-20 items-center justify-center rounded-xl border border-line bg-white px-4 text-center font-display text-lg font-semibold leading-tight text-charcoal transition-[transform,box-shadow,border-color,color] duration-300 hover:-translate-y-0.5 hover:border-gold hover:text-gold-deep hover:shadow-[var(--shadow-card)] motion-reduce:hover:translate-y-0 sm:text-[1.4rem]"
                  >
                    {brand.name}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="relative mt-8 text-center">
              <Link href="/brands" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink transition-colors hover:text-gold-deep">
                View all brands <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}

function SectionHeading({ id, eyebrow, title, href, linkLabel }: { id?: string; eyebrow: string; title: string; href: string; linkLabel: string }) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="eyebrow-rule">{eyebrow}</p>
        <h2 id={id} className="mt-3 text-[2rem] font-semibold leading-[1.08] sm:text-[2.6rem]">
          {title}
        </h2>
      </div>
      <Link
        href={href}
        className="group inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 py-2 text-xs font-medium text-ink transition-colors duration-200 hover:border-ink hover:bg-ink hover:text-ivory sm:px-5 sm:py-2.5 sm:text-sm"
      >
        {linkLabel}
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 sm:h-4 sm:w-4" aria-hidden="true" />
      </Link>
    </div>
  );
}

type BannerData = { id: string; title: string; subtitle: string | null; imageUrl: string; linkUrl: string | null; ctaLabel: string | null };

function PromoTile({ banner, featured }: { banner: BannerData; featured: boolean }) {
  const content = (
    <div
      className="theme-light group relative aspect-[4/3] overflow-hidden rounded-2xl bg-ink md:aspect-auto md:h-72 lg:h-80"
    >
      <Image src={banner.imageUrl} alt="" fill sizes={featured ? "(min-width: 768px) 60vw, 100vw" : "(min-width: 768px) 40vw, 100vw"} className="object-cover transition-transform duration-700 ease-out group-hover:scale-105" />
      <div className="absolute inset-0 bg-gradient-to-t from-onyx/85 via-onyx/25 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-6 text-ivory sm:p-8">
        <h3 className="text-3xl font-semibold leading-tight sm:text-4xl">{banner.title}</h3>
        {banner.subtitle ? <p className="mt-1.5 max-w-md text-[15px] leading-6 text-ivory/80">{banner.subtitle}</p> : null}
        {banner.ctaLabel ? (
          <span className="mt-4 inline-flex h-10 items-center gap-2 rounded-full border border-ivory/30 bg-ivory/10 px-4 text-sm font-semibold text-ivory backdrop-blur-sm transition-colors duration-300 group-hover:border-gold group-hover:bg-gold group-hover:text-onyx">
            {banner.ctaLabel} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </span>
        ) : null}
      </div>
    </div>
  );
  return banner.linkUrl ? (
    <Link href={banner.linkUrl} className="block rounded-2xl">
      {content}
    </Link>
  ) : (
    content
  );
}

/** Promo banner beside the hero slider: photo with a dark scrim, title, subtitle and a pill button. */
function SidePromo({ banner }: { banner: BannerData }) {
  const body = (
    <div className="theme-light group relative h-full min-h-[190px] overflow-hidden rounded-2xl bg-ink shadow-[0_18px_40px_-30px_rgb(23_23_23/0.8)] sm:min-h-[210px] lg:min-h-0">
      <Image
        src={banner.imageUrl}
        alt=""
        fill
        sizes="(min-width: 1024px) 30vw, (min-width: 640px) 50vw, 100vw"
        className="object-cover object-right transition-transform duration-700 ease-out group-hover:scale-105"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-onyx/85 via-onyx/35 to-transparent" aria-hidden="true" />
      <div className="relative flex h-full max-w-[64%] flex-col justify-center p-5 sm:p-6 lg:max-w-[80%] lg:p-5 xl:max-w-[64%] xl:p-6">
        <h2 className="text-2xl font-semibold leading-tight text-ivory sm:text-[1.75rem] lg:text-[1.4rem] xl:text-[1.75rem]">{banner.title}</h2>
        {banner.subtitle ? <p className="mt-1.5 line-clamp-2 text-[13px] leading-5 text-ivory/80">{banner.subtitle}</p> : null}
        {banner.linkUrl ? (
          <span className="mt-4 inline-flex h-9 w-fit items-center gap-1.5 whitespace-nowrap rounded-full bg-pearl px-4 text-[13px] font-semibold text-onyx shadow-sm transition-colors duration-300 group-hover:bg-gold">
            {banner.ctaLabel || "Shop now"}
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </span>
        ) : null}
      </div>
    </div>
  );
  return banner.linkUrl ? (
    <Link href={banner.linkUrl} className="block h-full rounded-2xl">
      {body}
    </Link>
  ) : (
    body
  );
}

function StripBanner({ banner }: { banner: BannerData }) {
  return (
    // Designed as light artwork with dark text, so it keeps the light palette in dark mode too.
    <div className="theme-light relative flex min-h-[280px] items-center overflow-hidden rounded-3xl bg-ivory text-ink ring-1 ring-line sm:min-h-[340px]">
      <Image src={banner.imageUrl} alt="" fill sizes="100vw" className="object-cover" />
      <div className="absolute inset-0 bg-gradient-to-r from-ivory/90 via-ivory/55 to-transparent" aria-hidden="true" />
      <div className="relative flex w-full flex-col gap-6 p-8 sm:flex-row sm:items-center sm:justify-between sm:p-12 lg:px-16">
        <div>
          <h2 className="text-3xl font-semibold leading-tight sm:text-4xl lg:text-5xl">{banner.title}</h2>
          {banner.subtitle ? <p className="mt-3 max-w-xl text-base leading-7 text-charcoal sm:text-lg">{banner.subtitle}</p> : null}
        </div>
        {banner.linkUrl ? (
          <ButtonLink href={banner.linkUrl} variant="primary" size="lg" className="self-start sm:self-auto">
            {banner.ctaLabel || "Learn more"}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </ButtonLink>
        ) : null}
      </div>
    </div>
  );
}
