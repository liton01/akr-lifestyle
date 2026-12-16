import { Sparkles, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AiTabs } from "@/components/admin/ai/ai-tabs";
import { approvalVisibility, expireApprovals } from "@/server/ai/approvals";
import { aiStatus } from "@/server/ai/config";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";

export const metadata: Metadata = { title: { default: "AKR AI", template: "%s · AKR AI" } };

/** The AKR AI dashboard: same agent, backend, permissions and data as the floating assistant. */
export default async function AiLayout({ children }: { children: ReactNode }) {
  const user = await requireStaffPage("ai:use", "/admin/ai");
  const settings = await getSettings();
  const status = aiStatus(settings.ai);
  await expireApprovals(prisma);
  const pendingApprovals = await prisma.aiActionApproval.count({ where: { AND: [approvalVisibility(user), { status: "PENDING" }] } });

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl bg-onyx px-5 pb-3 pt-5 text-pearl shadow-[0_20px_48px_-28px_rgb(23_23_23/0.9)] sm:px-7">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgb(198_166_107/0.35),transparent_65%)]" aria-hidden="true" />
        <div className="relative flex flex-wrap items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-gold-light via-gold to-gold-dark text-onyx">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">AKR Lifestyle</p>
            <h1 className="font-display text-3xl font-semibold leading-tight">AKR AI</h1>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-pearl/15 px-3 py-1 text-xs text-pearl/80">
            <span className={`h-2 w-2 rounded-full ${status.available ? "bg-success" : "bg-danger"}`} aria-hidden="true" />
            {status.available ? `${status.provider === "openai" ? "OpenAI" : "Google Gemini"} · ${status.model}` : "Unavailable"}
          </span>
        </div>
        <div className="relative mt-4">
          <AiTabs pendingApprovals={pendingApprovals} />
        </div>
      </div>
      {!status.available ? (
        <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-warning">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {status.reason}
        </p>
      ) : null}
      {children}
    </div>
  );
}
