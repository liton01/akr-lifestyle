import { Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { StoreSettings } from "@/lib/settings-schema";
import type { NavCategory } from "./header";
import { Logo } from "./logo";
import { FacebookIcon, InstagramIcon, LinkedinIcon, TiktokIcon, YoutubeIcon } from "./social-icons";

const headingClass = "font-sans text-xs font-semibold uppercase tracking-[0.2em] text-gold";
const linkClass = "inline-block text-ivory/70 transition-[color,transform] duration-200 hover:translate-x-0.5 hover:text-gold";

export function SiteFooter({ settings, nav }: { settings: StoreSettings; nav: NavCategory[] }) {
  const { general, social, footer } = settings;
  const socials = [
    { href: social.facebook, label: "Facebook", Icon: FacebookIcon },
    { href: social.instagram, label: "Instagram", Icon: InstagramIcon },
    { href: social.youtube, label: "YouTube", Icon: YoutubeIcon },
    { href: social.tiktok, label: "TikTok", Icon: TiktokIcon },
    { href: social.linkedin, label: "LinkedIn", Icon: LinkedinIcon },
  ].filter((s) => s.href);
  const whatsappDigits = general.whatsappNumber.replace(/\D/g, "");

  return (
    <footer className="theme-light relative mt-24 overflow-hidden bg-ink text-ivory/80">
      {/* Champagne hairline and a soft glow along the top edge. */}
      <div className="h-px bg-gradient-to-r from-transparent via-gold/60 to-transparent" aria-hidden="true" />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_50%_100%_at_50%_0%,rgb(198_166_107/0.12),transparent_70%)]"
        aria-hidden="true"
      />

      <div className="container-page relative grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-12 lg:gap-8 lg:py-20">
        <div className="lg:col-span-4 lg:pr-8">
          <Logo storeName={general.storeName} logoUrl={general.logoUrl || undefined} inverted />
          <p className="mt-4 font-display text-xl italic text-gold">{general.slogan}</p>
          <p className="mt-4 max-w-sm text-sm leading-7 text-ivory/65">{footer.aboutText}</p>
          {socials.length ? (
            <ul className="mt-7 flex gap-2.5">
              {socials.map(({ href, label, Icon }) => (
                <li key={label}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={label}
                    className="grid h-10 w-10 place-items-center rounded-full border border-ivory/15 bg-ivory/5 text-ivory/80 transition-colors duration-200 hover:border-gold hover:bg-gold hover:text-onyx"
                  >
                    <Icon className="h-4 w-4" />
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="lg:col-span-2">
          <h2 className={headingClass}>Shop</h2>
          <ul className="mt-5 space-y-3 text-sm">
            {nav.map((c) => (
              <li key={c.slug}>
                <Link href={`/category/${c.slug}`} className={linkClass}>
                  {c.name}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/offers" className={linkClass}>
                Offers
              </Link>
            </li>
          </ul>
        </div>

        <div className="lg:col-span-3">
          <h2 className={headingClass}>Customer care</h2>
          <ul className="mt-5 space-y-3 text-sm">
            {footer.links.map((link) => (
              <li key={`${link.label}-${link.href}`}>
                <Link href={link.href} className={linkClass}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-3">
          <h2 className={headingClass}>Contact</h2>
          <ul className="mt-5 space-y-4 text-sm">
            {general.contactPhone ? (
              <li className="flex items-start gap-3">
                <ContactIcon>
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                </ContactIcon>
                <a href={`tel:${general.contactPhone.replace(/[^\d+]/g, "")}`} className="pt-1.5 text-ivory/80 transition-colors hover:text-gold">
                  {general.contactPhone}
                </a>
              </li>
            ) : null}
            {whatsappDigits ? (
              <li className="flex items-start gap-3">
                <ContactIcon>
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                </ContactIcon>
                <a href={`https://wa.me/${whatsappDigits}`} target="_blank" rel="noopener noreferrer" className="pt-1.5 text-ivory/80 transition-colors hover:text-gold">
                  WhatsApp us
                </a>
              </li>
            ) : null}
            <li className="flex items-start gap-3">
              <ContactIcon>
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              </ContactIcon>
              <a href={`mailto:${general.contactEmail}`} className="break-all pt-1.5 text-ivory/80 transition-colors hover:text-gold">
                {general.contactEmail}
              </a>
            </li>
            {general.businessAddress ? (
              <li className="flex items-start gap-3">
                <ContactIcon>
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                </ContactIcon>
                <span className="pt-1.5 leading-6 text-ivory/80">{general.businessAddress}</span>
              </li>
            ) : null}
            {general.businessHours ? (
              <li className="inline-flex items-center gap-2 rounded-full border border-ivory/10 bg-ivory/5 px-3 py-1.5 text-xs text-ivory/70">
                <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                {general.businessHours}
              </li>
            ) : null}
          </ul>
        </div>
      </div>

      <div className="relative border-t border-ivory/10">
        <div className="container-page flex flex-col gap-2 py-6 text-xs text-ivory/55 sm:flex-row sm:items-center sm:justify-between">
          <p>{footer.copyrightText}</p>
          <p>Prices in Bangladeshi Taka (৳). Cash on delivery available nationwide.</p>
        </div>
      </div>
    </footer>
  );
}

function ContactIcon({ children }: { children: ReactNode }) {
  return <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ivory/5 text-gold ring-1 ring-ivory/10">{children}</span>;
}
