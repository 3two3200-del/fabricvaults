import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { GRADE_BANDS } from "~/lib/mergedEngine";
import {
  METRIC_WEIGHTS,
  SINGLE_METRIC_MIN_GRADE_2,
  SINGLE_METRIC_MIN_GRADE_3,
  type OpticalMetricName,
} from "~/lib/concussion";
import { BrandMark, BrandWordmark, SiteFooter } from "~/components/ui";
import { BRAND, siteUrl } from "~/lib/brand";

const TITLE = `${BRAND} — Webcam-based concussion screening aid`;
const DESCRIPTION =
  `${BRAND} is a webcam-based concussion screening aid: brief on-device oculomotor checks plus a symptom ` +
  `checklist produce an injury-grade estimate and a next-step protocol for licensed staff. These are ` +
  `uncalibrated estimates, not a diagnosis.`;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: siteUrl("/") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
    ],
  }),
  component: Landing,
});

const RAW_METRICS: { key: OpticalMetricName; title: string; desc: string }[] = [
  {
    key: "pupillary",
    title: "Pupillary response",
    desc: "Pupil-region constriction and light reactivity, estimated from a soft on-screen brightness pulse.",
  },
  {
    key: "saccade",
    title: "Saccade / latency",
    desc: "Gaze-shift timing and accuracy as the target jumps left and right.",
  },
  {
    key: "pursuit",
    title: "Smooth-pursuit tracking",
    desc: "Tracking error while following a slow, smoothly moving target.",
  },
  {
    key: "convergence",
    title: "Convergence",
    desc: "Inward eye alignment as the target moves to near distance.",
  },
];

const METRICS = RAW_METRICS.map((m, i) => ({ ...m, n: i + 1 }));

/**
 * Weight prose (bug-list RESIDUAL). The percentages are RENDERED FROM the engine's
 * shared METRIC_WEIGHTS constant, so this copy can never drift from the weights the
 * engine actually applies. Never hardcode a weight here.
 */
const WEIGHT_PROSE = METRICS.map(
  (m) => `${m.key.charAt(0).toUpperCase()}${m.key.slice(1)} ${Math.round(METRIC_WEIGHTS[m.key] * 100)}%`,
).join(", ");

/**
 * Presentation only (tone + protocol wording). The band NUMBERS are rendered
 * from the engine's shared GRADE_BANDS constant — the single source of the
 * cut-offs — so this page can never drift from what the engine actually grades
 * (bug-list item 12). Never hardcode a cut-off here.
 */
const GRADE_PRESENTATION = [
  { tone: "border-emerald-500/30 text-emerald-300", protocol: "Sideline continuation with monitoring" },
  { tone: "border-amber-500/30 text-amber-300", protocol: "Removal + serial assessment" },
  { tone: "border-red-500/30 text-red-300", protocol: "Emergency evaluation recommended" },
] as const;

const GRADES = GRADE_BANDS.map((band, i) => ({
  grade: String(band.grade),
  label: band.label,
  range: band.range,
  title: band.title,
  ...GRADE_PRESENTATION[i],
}));

/** Nav links shared by the desktop bar and the mobile panel (ITEM 10). */
const SECTION_LINKS = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#grading", label: "Grading" },
  { href: "#guardrails", label: "Guardrails" },
];

function Landing() {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  return (
    <div className="min-h-dvh overflow-x-hidden bg-slate-950 text-slate-100">
      {/* ================= Header ================= */}
      <header className="border-b border-slate-800">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4">
          <Link to="/" className="flex min-w-0 items-center gap-2" aria-label={`${BRAND} home`}>
            <BrandMark />
            <BrandWordmark />
          </Link>

          {/* Desktop nav (ITEM 10: hidden below md so nothing can overflow) */}
          <nav className="hidden items-center gap-5 text-sm md:flex">
            {SECTION_LINKS.map((l) => (
              <a key={l.href} href={l.href} className="text-slate-300 transition hover:text-cyan-300">
                {l.label}
              </a>
            ))}
            <Link to="/screen" className="text-slate-300 transition hover:text-cyan-300">
              Self-screen
            </Link>
            <Link
              to="/assess"
              className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-cyan-400"
            >
              Start assessment
            </Link>
          </nav>

          {/* Mobile nav toggle (ITEM 10) */}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm font-semibold text-slate-200 transition hover:border-slate-500 md:hidden"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              {menuOpen ? (
                <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
              ) : (
                <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
              )}
            </svg>
            Menu
          </button>
        </div>

        {menuOpen && (
          <nav id="mobile-nav" aria-label="Main" className="border-t border-slate-800 md:hidden">
            <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-3 text-sm">
              {SECTION_LINKS.map((l) => (
                <a
                  key={l.href}
                  href={l.href}
                  onClick={closeMenu}
                  className="rounded-lg px-2 py-2.5 text-slate-200 transition hover:bg-slate-900 hover:text-cyan-300"
                >
                  {l.label}
                </a>
              ))}
              <Link
                to="/screen"
                onClick={closeMenu}
                className="rounded-lg px-2 py-2.5 text-slate-200 transition hover:bg-slate-900 hover:text-cyan-300"
              >
                Self-screen
              </Link>
              <Link
                to="/assess"
                onClick={closeMenu}
                className="mt-1 rounded-lg bg-cyan-500 px-4 py-2.5 text-center text-sm font-bold text-slate-950 transition hover:bg-cyan-400"
              >
                Start assessment
              </Link>
            </div>
          </nav>
        )}
      </header>

      {/* ================= Hero ================= */}
      <section className="border-b border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <div className="mx-auto max-w-3xl text-center">
            <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-sm font-semibold text-cyan-300">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
              Sideline concussion &amp; TBI decision support
            </p>
            {/* ITEM 18: honest headline. No "objective"/"accurate"/"diagnostic" claim —
                the optical values are uncalibrated webcam heuristics. */}
            <h1 className="mt-5 text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
              Webcam-based concussion screening aid,{" "}
              <span className="text-cyan-400">right where the impact happens.</span>
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              {BRAND} estimates an injury grade from brief, on-device oculomotor checks — pupillary response, saccade
              latency, smooth pursuit, and convergence. Those values are <strong>uncalibrated estimates</strong>, not
              calibrated clinical measurements: a screening aid and decision support for licensed athletic trainers and
              team physicians, not a diagnosis.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                to="/assess"
                className="w-full rounded-xl bg-cyan-500 px-8 py-4 text-base font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400 sm:w-auto"
              >
                Run an optical assessment →
              </Link>
              <a
                href="#how-it-works"
                className="w-full rounded-xl border border-slate-700 px-8 py-4 text-base font-semibold text-slate-200 transition hover:border-slate-500 sm:w-auto"
              >
                How it works
              </a>
            </div>
            {/* ITEM 19: disclaimer text is >=14px and >=4.5:1 (.disclaimer). */}
            <p className="disclaimer mt-6">
              For licensed athletic trainers and team physicians. Decision support — not a diagnosis. Emergency-triage
              criteria always override. Frames never leave the device.
            </p>
            <p className="disclaimer mt-4">
              Checking symptoms for yourself?{" "}
              <Link to="/screen" className="font-semibold text-cyan-300 underline-offset-2 hover:underline">
                Use the consumer self-screen →
              </Link>{" "}
              <span className="text-slate-400">(self-screening only. Not a diagnosis.)</span>
            </p>
          </div>
        </div>
      </section>

      {/* ================= How it works ================= */}
      <section id="how-it-works" className="border-b border-slate-800">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <p className="text-center text-sm font-bold uppercase tracking-[0.25em] text-cyan-300">How it works</p>
          <h2 className="mt-3 text-center text-3xl font-bold tracking-tight">Three steps on the sideline</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              {
                n: "A",
                title: "Emergency-triage check",
                body: "Any of four red flags — LOC > 1 min, GCS < 13, worsening double vision, or severe cervical tenderness — triggers immediate emergency escalation. This runs first and overrides everything.",
                tone: "border-red-500/30",
                badge: "border-red-500/50 text-red-300",
              },
              {
                n: "B",
                title: "Optical assessment",
                body: "A 14-second on-device webcam capture runs four oculomotor heuristics, or a structured manual self-report maps to the same metrics. No frames leave the device.",
                tone: "border-cyan-500/30",
                badge: "border-cyan-500/50 text-cyan-300",
              },
              {
                n: "C",
                title: "Grade + next-step protocol",
                body: "Metrics are fused into an injury-grade estimate (1 mild / 2 moderate / 3 severe) with the protocol that fits — sideline monitoring, removal + serial assessment, or emergency referral. Drivers shown transparently.",
                tone: "border-emerald-500/30",
                badge: "border-emerald-500/50 text-emerald-300",
              },
            ].map((s) => (
              <div key={s.n} className={`rounded-2xl border bg-slate-900/40 p-6 ${s.tone}`}>
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-full border font-mono text-lg font-bold ${s.badge}`}
                >
                  {s.n}
                </span>
                <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">{s.body}</p>
              </div>
            ))}
          </div>

          {/* Optical modality */}
          <div className="mt-12 rounded-2xl border border-slate-800 bg-slate-900/40 p-6">
            <h3 className="text-lg font-bold">The optical modality</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              {BRAND} reads movement of the eyes and pupils from a standard webcam. Each of the four checks is
              an <strong>estimate</strong> — an oculomotor heuristic, not a calibrated clinical measurement:
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {METRICS.map((m) => (
                <div key={m.key} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                  <p className="font-mono text-sm text-cyan-300">0{m.n} · {m.key.toUpperCase()}</p>
                  <p className="mt-2 text-sm font-bold">{m.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">{m.desc}</p>
                </div>
              ))}
            </div>
            <p className="disclaimer mt-4">
              Capture runs entirely on the device (getUserMedia) — video frames are analysed locally and never uploaded.
              If the webcam is denied or unavailable, a structured manual self-report feeds the same four metrics and the
              same grading pipeline.
            </p>
          </div>
        </div>
      </section>

      {/* ================= Grading ================= */}
      <section id="grading" className="border-b border-slate-800">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <p className="text-center text-sm font-bold uppercase tracking-[0.25em] text-cyan-300">Injury-grade estimate</p>
          <h2 className="mt-3 text-center text-3xl font-bold tracking-tight">A concise, transparent grading scheme</h2>
          {/* RESIDUAL: weights + escalators are templated from the shared engine
              constants so the displayed numbers cannot drift from the API config. */}
          <p className="mx-auto mt-3 max-w-2xl text-center text-sm leading-relaxed text-slate-300">
            Each metric scores 0–100 (0 = expected; 100 = maximal deviation). Metrics are weighted — {WEIGHT_PROSE} —
            re-normalized when some are missing, and fused into a composite. Any single metric ≥{" "}
            {SINGLE_METRIC_MIN_GRADE_2} bumps the grade, and any ≥ {SINGLE_METRIC_MIN_GRADE_3} forces Grade 3.
          </p>
          <div className="mx-auto mt-8 grid max-w-4xl gap-4 md:grid-cols-3">
            {GRADES.map((g) => (
              <div key={g.grade} className={`rounded-2xl border bg-slate-900/40 p-6 ${g.tone}`}>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-4xl font-bold">{g.grade}</span>
                  <span className="text-lg font-semibold capitalize">{g.label}</span>
                </div>
                <p className="mt-1 font-mono text-sm text-slate-300">{g.range}</p>
                <p className="mt-3 text-sm font-semibold">{g.protocol}</p>
              </div>
            ))}
          </div>
          <p className="disclaimer mx-auto mt-6 max-w-2xl text-center">
            The thresholds, weights, and manual-fallback mapping shown here are published by the engine itself — the live
            configuration is served at <code className="text-cyan-300">/api/engine</code>, so this page cannot drift from
            what actually grades an assessment. Grades and protocols are estimates for decision support — the athlete's
            condition can change, so reassess whenever symptoms evolve.
          </p>
        </div>
      </section>

      {/* ================= Guardrails ================= */}
      <section id="guardrails" className="border-b border-slate-800">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <p className="text-center text-sm font-bold uppercase tracking-[0.25em] text-cyan-300">Safety first</p>
          <h2 className="mt-3 text-center text-3xl font-bold tracking-tight">Guardrails on every surface</h2>
          <div className="mx-auto mt-8 grid max-w-4xl gap-4 md:grid-cols-2">
            {[
              {
                title: "Emergency triage overrides everything",
                body: "LOC > 1 minute, GCS < 13, worsening double vision, or severe cervical tenderness produce an immediate escalation result — before and regardless of any optical metrics.",
                tone: "border-red-500/30",
              },
              {
                title: "No frames leave the device",
                body: "Webcam capture runs locally via getUserMedia. Video never uploads; only the four derived estimate scores feed the results view.",
                tone: "border-cyan-500/30",
              },
              {
                title: "Manual fallback, same pipeline",
                body: "When the camera is denied or unavailable, a structured self-report maps to the identical four-metric scales — marked as low-signal estimates.",
                tone: "border-slate-700",
              },
              {
                title: "Transparency",
                body: "The results surface shows each metric, its confidence, and exactly how it contributed to the grade — so the licensed staff can apply their own judgment.",
                tone: "border-emerald-500/30",
              },
            ].map((g) => (
              <div key={g.title} className={`rounded-2xl border bg-slate-900/40 p-6 ${g.tone}`}>
                <h3 className="text-base font-bold">{g.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">{g.body}</p>
              </div>
            ))}
          </div>

          <div className="mx-auto mt-10 max-w-3xl rounded-2xl border border-amber-500/30 bg-amber-500/5 p-6">
            <p className="text-sm font-bold uppercase tracking-widest text-amber-300">
              Decision support — not a diagnosis
            </p>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              {BRAND} is a decision-support aid for <strong>licensed athletic trainers and team physicians</strong>.
              It does not diagnose concussion, clear anyone to play, or direct medical care. Optical values are
              uncalibrated heuristics to be validated before any clinical claim, and this tool supplements — never
              replaces — your evaluation, judgment, and institution's concussion protocol. Emergency-triage criteria
              always override any assessment output.
            </p>
          </div>

          <div className="mt-10 text-center">
            <Link
              to="/assess"
              className="inline-block rounded-xl bg-cyan-500 px-8 py-4 text-base font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400"
            >
              Start the optical assessment →
            </Link>
          </div>
        </div>
      </section>

      {/* ================= Footer ================= */}
      <SiteFooter />
    </div>
  );
}
