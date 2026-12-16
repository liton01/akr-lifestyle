"use client";

import { CheckCircle2, Clock, ExternalLink, Loader2, ShieldAlert, ShieldCheck, TriangleAlert, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ApprovalDecisionResult, ApprovalView } from "@/lib/ai/types";
import { cn } from "@/lib/utils";
import { humanize, useAiChat } from "./chat-context";

type Outcome = { status: string; message: string; result?: { label: string; value: string }[] };

async function readError(response: Response) {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error ?? "Something went wrong.";
  } catch {
    return "Something went wrong.";
  }
}

/**
 * Confirmation card for an AI-proposed change. Nothing happens until the user approves, and
 * approving needs a second, explicit "Yes" click. The server re-checks permission, the order's
 * or stock's current state, and runs the change at most once.
 */
export function ApprovalCard({ view, compact = false }: { view: ApprovalView; compact?: boolean }) {
  const { onNavigate } = useAiChat();
  const [status, setStatus] = useState(view.status);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const expired = status === "PENDING" && timedOut;

  // Mark the card expired when its approval window passes (the server enforces this too).
  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), Math.max(0, new Date(view.expiresAt).getTime() - Date.now()));
    return () => clearTimeout(timer);
  }, [view.expiresAt]);

  // The card may be old (from history): refresh its real status from the server.
  useEffect(() => {
    let active = true;
    fetch(`/api/ai/approvals/${encodeURIComponent(view.approvalId)}`, { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { status: string; errorMessage: string | null }) : null))
      .then((latest) => {
        if (!active || !latest) return;
        setStatus(latest.status);
        if (latest.status === "FAILED" && latest.errorMessage) setOutcome({ status: "FAILED", message: latest.errorMessage });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [view.approvalId]);

  async function decide(decision: "approve" | "reject") {
    setWorking(true);
    setError(null);
    try {
      const response = await fetch(`/api/ai/approvals/${encodeURIComponent(view.approvalId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (!response.ok) {
        setError(await readError(response));
        const latest = await fetch(`/api/ai/approvals/${encodeURIComponent(view.approvalId)}`, { cache: "no-store" });
        if (latest.ok) setStatus(((await latest.json()) as { status: string }).status);
        return;
      }
      const result = (await response.json()) as ApprovalDecisionResult;
      setStatus(result.status);
      setOutcome({ status: result.status, message: result.message, result: result.result });
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setWorking(false);
      setConfirming(false);
    }
  }

  const pending = status === "PENDING" && !expired;
  const StatusIcon = status === "EXECUTED" ? CheckCircle2 : status === "FAILED" ? XCircle : pending ? ShieldAlert : status === "REJECTED" || status === "CANCELLED" ? XCircle : Clock;

  return (
    <div className={cn("overflow-hidden rounded-xl border bg-white text-sm", pending ? "border-gold/60 shadow-[0_8px_24px_-16px_rgb(125_101_53/0.8)]" : "border-line")}>
      <div className="flex items-start gap-3 bg-onyx px-4 py-3 text-pearl">
        <StatusIcon className={cn("mt-0.5 h-5 w-5 shrink-0", status === "EXECUTED" ? "text-success" : status === "FAILED" ? "text-danger" : "text-gold")} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gold">{pending ? "Needs your approval" : expired ? "Expired" : humanize(status)}</p>
          <p className="font-semibold leading-snug">{view.title}</p>
        </div>
        {view.entity.adminUrl ? (
          <Link href={view.entity.adminUrl} onClick={onNavigate} className="inline-flex shrink-0 items-center gap-1 text-xs text-pearl/70 hover:text-gold">
            Open <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      {!compact ? (
        <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1.5 px-4 py-3 text-[13px]">
          {view.details.map((d) => (
            <div key={d.label} className="contents">
              <dt className="text-muted">{d.label}</dt>
              <dd className="min-w-0 break-words font-medium text-ink">{d.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {view.warnings.length ? (
        <ul className="space-y-1 border-t border-line bg-warning/5 px-4 py-2.5 text-[13px] text-warning">
          {view.warnings.map((w) => (
            <li key={w} className="flex gap-2">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {w}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="border-t border-line px-4 py-3">
        {outcome ? (
          <div className={cn("rounded-lg px-3 py-2 text-[13px]", outcome.status === "EXECUTED" ? "bg-success/10 text-success" : outcome.status === "FAILED" ? "bg-danger/10 text-danger" : "bg-ivory text-charcoal")} role="status">
            <p className="font-semibold">{outcome.message}</p>
            {outcome.result?.map((r) => (
              <p key={r.label}>
                {r.label}: <span className="font-medium">{r.value}</span>
              </p>
            ))}
          </div>
        ) : pending ? (
          confirming ? (
            <div className="space-y-2">
              <p className="text-[13px] text-ink">
                <ShieldCheck className="mr-1 inline h-4 w-4 text-gold-dark" aria-hidden="true" />
                Are you sure? This will be applied right away.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => decide("approve")} disabled={working} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-br from-gold to-gold-dark px-4 text-sm font-semibold text-onyx disabled:opacity-60">
                  {working ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                  Yes, approve
                </button>
                <button type="button" onClick={() => setConfirming(false)} disabled={working} className="h-9 rounded-lg border border-line px-4 text-sm text-ink hover:bg-ivory">
                  Back
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setConfirming(true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-onyx px-4 text-sm font-semibold text-pearl hover:bg-ink-soft">
                <CheckCircle2 className="h-4 w-4 text-gold" aria-hidden="true" />
                Approve
              </button>
              <button type="button" onClick={() => decide("reject")} disabled={working} className="h-9 rounded-lg border border-line px-4 text-sm text-ink hover:bg-ivory disabled:opacity-60">
                Reject
              </button>
              <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted">
                <Clock className="h-3 w-3" aria-hidden="true" />
                Expires {new Date(view.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
              </span>
            </div>
          )
        ) : (
          <p className="text-[13px] text-muted">
            {expired || status === "EXPIRED" ? "This request expired without a decision. Nothing was changed." : status === "REJECTED" ? "Rejected. Nothing was changed." : status === "CANCELLED" ? "Withdrawn. Nothing was changed." : status === "EXECUTED" ? "Approved and done." : `Status: ${humanize(status)}`}
          </p>
        )}
        {error ? (
          <p className="mt-2 text-[13px] text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
