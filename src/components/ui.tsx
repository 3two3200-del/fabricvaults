import type { ReactNode } from "react";
import type { Confidence, OpticalMetric } from "~/lib/concussion";
import { Link } from "@tanstack/react-router";
import { BRAND, COMPANY_NAME, CONTACT_EMAIL } from "~/lib/brand";

/** Decision-support + emergency-override disclaimer (carried on every results surface). */
export function DecisionSupportDisclaimer({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  return (
    <div
      className={`rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-sm leading-relaxed text-slate-300 ${className}`}
    >
      <span className="font-bold uppercase tracking-widest text-amber-300/90">
        Decision support · not a diagnosis.
      </span>{" "}
      The {BRAND} engine produces optical estimates for licensed athletic trainers and team physicians. It does not
      diagnose concussion, clear anyone to play, or direct medical care. Optical values are uncalibrated heuristics to
      be validated before any clinical claim. Emergency-triage criteria always override the grade and protocol, and the
      athlete's condition can change — reassess whenever symptoms evolve.
      {!compact && (
        <>
          {" "}
          This tool supplements, never replaces, your evaluation, judgment, and institution's concussion protocol.
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Brand mark (ITEM 16)                                               */
/* ------------------------------------------------------------------ */

/**
 * Square logo badge. Replaces the old "CS" (ConcussionScope initials) residual.
 * Decorative only — the accessible name lives on the wordmark beside it.
 */
export function BrandMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-lg bg-cyan-500 text-slate-950 ${className}`}
    >
      <svg viewBox="0 0 64 64" className="h-[62%] w-[62%]" fill="none" stroke="currentColor" strokeWidth="6">
        <path d="M32 12c13 0 23 5 26 12-3 7-13 12-26 12S9 31 6 24c3-7 13-12 26-12Z" strokeLinejoin="round" />
        <circle cx="32" cy="24" r="5.5" fill="currentColor" stroke="none" />
        <path d="M20 46h24M25 55h14" strokeLinecap="round" opacity=".7" />
      </svg>
    </span>
  );
}

/**
 * Text wordmark. Rendered as ONE contiguous text node on purpose: the brand must
 * appear as the literal string "SafeNoggin" in the served HTML (grep gate), so the
 * name is never split across elements.
 */
export function BrandWordmark({ className = "text-xl" }: { className?: string }) {
  return <span className={`font-bold tracking-tight text-slate-100 ${className}`}>{BRAND}</span>;
}

/**
 * Site footer — company name + contact + /privacy and /terms links, carried on
 * every page (ITEM 11). All small print here is >=14px and >=4.5:1 (ITEM 19).
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-slate-800 bg-slate-950">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-2">
            <BrandMark className="h-7 w-7" />
            <BrandWordmark className="text-sm" />
          </div>
          <nav aria-label="Site" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <Link to="/assess" className="text-slate-300 transition hover:text-cyan-300">
              Licensed assessment
            </Link>
            <Link to="/screen" className="text-slate-300 transition hover:text-cyan-300">
              Consumer self-screen
            </Link>
            <Link to="/privacy" className="text-slate-300 transition hover:text-cyan-300">
              Privacy
            </Link>
            <Link to="/terms" className="text-slate-300 transition hover:text-cyan-300">
              Terms
            </Link>
          </nav>
        </div>
        <div className="disclaimer mt-6 space-y-1">
          <p>
            {COMPANY_NAME} &middot;{" "}
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="font-semibold text-cyan-300 underline-offset-2 hover:underline"
            >
              {CONTACT_EMAIL}
            </a>
          </p>
          <p>
            Decision support for licensed athletic trainers &amp; team physicians. Not a diagnosis. Emergency-triage
            criteria always override.
          </p>
        </div>
      </div>
    </footer>
  );
}

export function Chip({
  children,
  tone = "slate",
}: {
  children: ReactNode;
  tone?: "slate" | "cyan" | "amber" | "emerald" | "red";
}) {
  const tones: Record<string, string> = {
    slate: "border-slate-700 text-slate-400",
    cyan: "border-cyan-500/40 text-cyan-300",
    amber: "border-amber-500/40 text-amber-300",
    emerald: "border-emerald-500/40 text-emerald-300",
    red: "border-red-500/40 text-red-300",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function StepBadge({ n, active, done }: { n: number; active: boolean; done: boolean }) {
  const cls = done
    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
    : active
      ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-300"
      : "border-slate-700 bg-slate-900 text-slate-600";
  return (
    <span className={`flex h-7 w-7 items-center justify-center rounded-full border font-mono text-xs font-bold ${cls}`}>
      {done ? "✓" : n}
    </span>
  );
}

export function ConfidenceTag({ level }: { level: Confidence }) {
  const map: Record<Confidence, { cls: string; label: string }> = {
    high: { cls: "border-emerald-500/40 text-emerald-300", label: "high signal" },
    medium: { cls: "border-cyan-500/40 text-cyan-300", label: "medium signal" },
    low: { cls: "border-amber-500/40 text-amber-300", label: "low signal" },
  };
  const m = map[level];
  return <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${m.cls}`}>{m.label}</span>;
}

/** One optical metric rendered as a labelled 0–100 estimate bar. */
export function MetricBar({ metric }: { metric: OpticalMetric }) {
  const tone =
    metric.value >= 67 ? "bg-red-500" : metric.value >= 35 ? "bg-amber-500" : "bg-emerald-500";
  const pct = Math.min(100, Math.max(0, metric.value));
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-200">{metric.label}</p>
        <ConfidenceTag level={metric.confidence} />
      </div>
      <div className="mt-3 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
          <div className={`h-full ${tone} rounded-full transition-all duration-500`} style={{ width: `${pct}%` }} />
        </div>
        <p className="w-12 text-right font-mono text-sm font-bold text-slate-100">
          {metric.value}
          <span className="text-xs font-normal text-slate-500">/100</span>
        </p>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-500">{metric.note}</p>
    </div>
  );
}

/** Emergency-triage alert used when any triage criterion is present. */
export function TriageAlert({ criteria }: { criteria: string[] }) {
  return (
    <div className="rounded-2xl border-2 border-red-500/60 bg-red-950/40 p-6">
      <p className="text-sm font-bold uppercase tracking-widest text-red-300">
        ⚠ Emergency triage required — escalate to emergency evaluation now
      </p>
      <ul className="mt-3 space-y-1.5">
        {criteria.map((c) => (
          <li key={c} className="flex items-start gap-2 text-sm text-red-100">
            <span className="mt-0.5 text-red-400">●</span>
            <span>{c}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs leading-relaxed text-red-200/70">
        One or more emergency-triage criteria are present. This overrides any injury-grade estimate from the optical
        assessment. Escalate now — do not delay based on optical metrics, and do not leave the athlete unattended.
      </p>
    </div>
  );
}