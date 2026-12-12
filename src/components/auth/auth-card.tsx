import type { ReactNode } from "react";

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative">
      {/* Soft champagne glow behind the card. */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_50%_70%_at_50%_0%,rgb(198_166_107/0.14),transparent_70%)]"
        aria-hidden="true"
      />
      <div className="container-page relative flex justify-center py-12 sm:py-20">
        <div className="w-full max-w-md">
          <div className="mb-8 text-center">
            <p className="eyebrow inline-flex items-center gap-3 before:h-px before:w-6 before:bg-gold/60 before:content-[''] after:h-px after:w-6 after:bg-gold/60 after:content-['']">
              AKR Lifestyle
            </p>
            <h1 className="mt-3 text-4xl font-semibold sm:text-[2.75rem]">{title}</h1>
            {subtitle ? <p className="mt-3 text-sm leading-6 text-muted">{subtitle}</p> : null}
          </div>
          <div className="card relative overflow-hidden p-6 sm:p-8">
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-gold-light via-gold to-gold-dark" aria-hidden="true" />
            {children}
          </div>
          {footer ? <div className="mt-6 text-center text-sm text-charcoal">{footer}</div> : null}
        </div>
      </div>
    </div>
  );
}
