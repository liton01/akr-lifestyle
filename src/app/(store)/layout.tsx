import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { ContactLauncher } from "@/components/store/contact-launcher";
import { SiteFooter } from "@/components/store/footer";
import { AnnouncementBar, SiteHeader, buildNav } from "@/components/store/header";
import { MiniCartTab } from "@/components/store/mini-cart-tab";
import { formatBDT } from "@/lib/money";
import { THEME_COOKIE, parseTheme } from "@/lib/theme";
import { getCurrentUser } from "@/server/auth/session";
import { getCategoryIndex, getSettings } from "@/server/cache";
import { getCartOwner } from "@/server/cart-session";
import { getChatOwner } from "@/server/chat-session";
import { prisma } from "@/server/db";
import { isAssistantConfigured } from "@/server/env";
import { cartItemCount, getCartView } from "@/server/services/cart";
import { chatState } from "@/server/services/live-chat";

export default async function StoreLayout({ children }: { children: ReactNode }) {
  const [settings, categories, user] = await Promise.all([getSettings(), getCategoryIndex(), getCurrentUser()]);
  const owner = await getCartOwner();
  const [count, chat] = await Promise.all([cartItemCount(prisma, owner), getChatOwner().then((chatOwner) => chatState(prisma, chatOwner))]);
  // Price the cart for the floating mini-cart tab only when it has items. Items after their
  // discounts and any coupon, before delivery (the district is not known yet). If pricing fails,
  // the tab still shows the count and links to the cart.
  const cartTotal =
    count > 0
      ? await getCartView(prisma, owner, {
          freeDeliveryEnabled: settings.commerce.freeDeliveryEnabled,
          maxPerLine: settings.commerce.maxQuantityPerLine,
        })
          .then(({ totals }) => formatBDT(Math.max(0, totals.merchandiseTotal - totals.couponDiscount)))
          .catch(() => null)
      : null;
  const nav = buildNav(categories);
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    // data-theme switches the colour tokens for the whole storefront (see globals.css); admin and print pages are unaffected.
    <div data-store-root data-theme={theme} className="flex min-h-screen flex-col bg-white text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-ink focus:px-4 focus:py-2 focus:text-ivory">
        Skip to content
      </a>
      <AnnouncementBar settings={settings} />
      <SiteHeader settings={settings} nav={nav} user={user} cartCount={count} theme={theme} />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter settings={settings} nav={nav} />
      <MiniCartTab count={count} totalLabel={cartTotal} />
      {/* Call, WhatsApp, ShopBuddy (the AI) and Live Chat with staff behind one button. */}
      <ContactLauncher
        phone={settings.general.contactPhone}
        whatsappNumber={settings.general.whatsappNumber}
        assistantEnabled={isAssistantConfigured()}
        storeName={settings.general.storeName}
        logoUrl={settings.general.logoUrl || null}
        chat={chat}
      />
    </div>
  );
}
