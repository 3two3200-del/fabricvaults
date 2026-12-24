import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  EMERGENCY_CRITERIA,
  GRADE_SCHEME,
  METRIC_META,
  type EmergencyFindings,
  type ManualInputs,
  type OpticalMetric,
  type ProtocolId,
} from "~/lib/concussion";
import {
  manualHardSigns,
  runMergedAssessment,
  type AppliedOverride,
  type ClinicalFindings,
  type MergedAssessmentResult,
} from "~/lib/mergedEngine";
import { OpticalScanner } from "~/components/OpticalScanner";
import { ManualOpticalForm } from "~/components/ManualOpticalForm";
import {
  BrandMark,
  BrandWordmark,
  Chip,
  DecisionSupportDisclaimer,
  MetricBar,
  SiteFooter,
  StepBadge,
} from "~/components/ui";
import { BRAND, siteUrl } from "~/lib/brand";

const TITLE = `Assessment — ${BRAND}`;
const DESCRIPTION =
  `Run a ${BRAND} assessment: an emergency-triage check first, then a webcam or manual optical assessment, ` +
  `mapped to an injury-grade estimate and a next-step protocol for licensed athletic trainers and team physicians.`;

export const Route = createFileRoute("/assess")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: siteUrl("/assess") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
    ],
  }),
  component: AssessRoute,
});

type Step = "triage" | "optical" | "result" | "emergency";

const STEP_ORDER: readonly Step[] = ["triage", "optical", "result", "emergency"];

const emptyTriage = (): EmergencyFindings => ({
  locOver1Min: false,
  gcsUnder13: false,
  worseningDiplopia: false,
  severeCervicalTenderness: false,
});

const PROTOCOL_LABEL: Record<ProtocolId, { tone: "emerald" | "amber" | "red"; icon: string }> = {
  "sideline-continuation": { tone: "emerald", icon: "◉" },
  "removal-serial": { tone: "amber", icon: "▲" },
  "emergency-referral": { tone: "red", icon: "⚠" },
};

/* ------------------------------------------------------------------ */
/* ITEM 22 — progress persistence (sessionStorage + history entries)    */
/* ------------------------------------------------------------------ */

const PROGRESS_KEY = "ocucon.assess.progress.v1";

interface Progress {
  step: Step;
  triage: EmergencyFindings;
  metrics: OpticalMetric[];
  mode: "webcam" | "manual";
  manualInputs: ManualInputs | null;
}

function readProgress(): Progress | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PROGRESS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Progress>;
    if (!parsed || !STEP_ORDER.includes(parsed.step as Step)) return null;
    return {
      step: parsed.step as Step,
      triage: { ...emptyTriage(), ...(parsed.triage ?? {}) },
      metrics: Array.isArray(parsed.metrics) ? parsed.metrics : [],
      mode: parsed.mode === "manual" ? "manual" : "webcam",
      manualInputs: parsed.manualInputs ?? null,
    };
  } catch {
    return null;
  }
}

function AssessRoute() {
  const [step, setStep] = useState<Step>("triage");
  const [triage, setTriage] = useState<EmergencyFindings>(emptyTriage);
  const [metrics, setMetrics] = useState<OpticalMetric[]>([]);
  const [mode, setMode] = useState<"webcam" | "manual">("webcam");
  const [manualKey, setManualKey] = useState(0);
  const [manualInputs, setManualInputs] = useState<ManualInputs | null>(null);
  const [hydrated, setHydrated] = useState(false);

  /* ----- ITEM 22: Back returns to the previous step; refresh resumes. ----- */
  const goTo = useCallback((next: Step) => {
    setStep(next);
    if (typeof window === "undefined") return;
    try {
      const url = `${window.location.pathname}?step=${next}`;
      window.history.pushState({ ocuconAssessStep: next }, "", url);
    } catch {
      /* history unavailable — sessionStorage still carries the step */
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    // 1) restore the saved snapshot (sessionStorage) — survives refresh.
    const saved = readProgress();
    const urlStep = (() => {
      try {
        const p = new URLSearchParams(window.location.search).get("step") as Step | null;
        return p && STEP_ORDER.includes(p) ? p : null;
      } catch {
        return null;
      }
    })();
    let initial: Step = "triage";
    if (saved) {
      setTriage(saved.triage);
      setMetrics(saved.metrics);
      setMode(saved.mode);
      setManualInputs(saved.manualInputs);
      initial = urlStep ?? saved.step;
    } else if (urlStep) {
      initial = urlStep;
    }
    // If the saved step is the result screen but its inputs are gone, fall back.
    if (initial === "result" && (!saved || saved.metrics.length === 0)) initial = "triage";
    setStep(initial);
    // 2) seed this history entry so Back from step B lands on step A, not home.
    try {
      window.history.replaceState({ ocuconAssessStep: initial }, "", `${window.location.pathname}?step=${initial}`);
    } catch {
      /* ignore */
    }
    // 3) browser Back/Forward moves between our steps.
    const onPop = (event: PopStateEvent) => {
      const state = event.state as { ocuconAssessStep?: Step } | null;
      const next = state?.ocuconAssessStep;
      if (next && STEP_ORDER.includes(next)) setStep(next);
      else setStep("triage");
    };
    window.addEventListener("popstate", onPop);
    setHydrated(true);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !hydrated) return;
    try {
      const snapshot: Progress = { step, triage, metrics, mode, manualInputs };
      window.sessionStorage.setItem(PROGRESS_KEY, JSON.stringify(snapshot));
    } catch {
      /* storage unavailable — URL param still carries the step */
    }
  }, [hydrated, step, triage, metrics, mode, manualInputs]);

  /* ----- ITEM 2: the camera is released whenever we leave the optical step. ----- */
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (step === "optical") return;
    (window as unknown as { __ocuconStopCamera?: () => void }).__ocuconStopCamera?.();
  }, [step]);

  /* ----- G1 handoff: grade through the MERGED engine on this page too. ----- */
  const findings: ClinicalFindings = useMemo(
    () => (mode === "manual" && manualInputs ? manualHardSigns(manualInputs) : {}),
    [mode, manualInputs],
  );

  const result: MergedAssessmentResult | null = useMemo(() => {
    if (metrics.length === 0) return null;
    try {
      return runMergedAssessment({ emergency: triage, metrics, findings });
    } catch {
      return null;
    }
  }, [metrics, triage, findings]);

  const triageTriggered = EMERGENCY_CRITERIA.some((c) => triage[c.key]);
  const triageLabels = EMERGENCY_CRITERIA.filter((c) => triage[c.key]).map((c) => c.label);
  const overrideReasons: string[] = (result?.overrides ?? []).map((o) => `${o.rule} — ${o.reason}`);

  const resetAll = () => {
    setTriage(emptyTriage());
    setMetrics([]);
    setManualInputs(null);
    setMode("webcam");
    setManualKey((k) => k + 1);
    if (typeof window !== "undefined") {
      (window as unknown as { __ocuconStopCamera?: () => void }).__ocuconStopCamera?.();
      try {
        window.sessionStorage.removeItem(PROGRESS_KEY);
      } catch {
        /* ignore */
      }
    }
    goTo("triage");
  };

  const startOptical = () => {
    setMetrics([]);
    setManualInputs(null);
    setManualKey((k) => k + 1);
    goTo("optical");
  };

  /* ------------------------- EMERGENCY (items 5 + G1) ------------------------- */
  if (step === "emergency") {
    return (
      <Shell step={0} title="Stop — emergency escalation" showSteps={false}>
        <EmergencyStop criteria={triageLabels} reasons={[]} onRestart={resetAll} />
      </Shell>
    );
  }

  /* ------------------------- STEP A: TRIAGE ------------------------- */
  if (step === "triage") {
    return (
      <Shell step={1} title="Step A · Emergency-triage check">
        <div className="mx-auto max-w-2xl">
          <div className="rounded-2xl border border-red-500/25 bg-red-950/20 p-6">
            <p className="text-sm font-bold uppercase tracking-widest text-red-300">
              ⚠ Checked first — overrides everything
            </p>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Before any optical assessment, confirm whether ANY of the following is present. If any box is ticked, the
              result is an immediate <strong>emergency escalation</strong> regardless of optical metrics — the
              assessment stops and the emergency screen is shown.
            </p>
            <div className="mt-4 space-y-2.5">
              {EMERGENCY_CRITERIA.map((c) => (
                <label
                  key={c.key}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                    triage[c.key]
                      ? "border-red-500/60 bg-red-500/10"
                      : "border-slate-700 bg-slate-900/50 hover:border-slate-500"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={triage[c.key]}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setTriage((t) => ({ ...t, [c.key]: checked }));
                      // ITEM 5: a ticked red flag IMMEDIATELY routes to the emergency
                      // screen — there is no continuation path from here.
                      if (checked) goTo("emergency");
                    }}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-red-500"
                  />
                  <span className={`min-w-0 text-sm font-medium ${triage[c.key] ? "text-red-100" : "text-slate-200"}`}>
                    {c.label}
                  </span>
                </label>
              ))}
            </div>
            <p className="disclaimer mt-4">
              These are factual red flags for escalation, not estimates. When uncertain, err on the side of escalation —
              this tool never overrides a clinician's decision to escalate.
            </p>
          </div>
          <button
            type="button"
            disabled={triageTriggered}
            onClick={startOptical}
            className={`mt-6 w-full rounded-lg px-5 py-3 text-sm font-bold transition ${
              triageTriggered
                ? "cursor-not-allowed bg-slate-800 text-slate-600"
                : "bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            }`}
          >
            {triageTriggered ? "EMERGENCY CRITERION PRESENT — ASSESSMENT STOPPED" : "NO EMERGENCY CRITERIA — CONTINUE →"}
          </button>
          <DecisionSupportDisclaimer compact className="mt-4" />
        </div>
      </Shell>
    );
  }

  /* ------------------------- STEP B: OPTICAL ------------------------- */
  if (step === "optical") {
    return (
      <Shell step={2} title="Step B · Optical assessment">
        <div className="mx-auto max-w-2xl">
          <div className="mb-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setMode("webcam");
                setManualInputs(null);
                setManualKey((k) => k + 1);
              }}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                mode === "webcam"
                  ? "bg-cyan-500 text-slate-950"
                  : "border border-slate-700 text-slate-300 hover:border-slate-500"
              }`}
            >
              Webcam capture
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("manual");
                (window as unknown as { __ocuconStopCamera?: () => void }).__ocuconStopCamera?.();
              }}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                mode === "manual"
                  ? "bg-cyan-500 text-slate-950"
                  : "border border-slate-700 text-slate-300 hover:border-slate-500"
              }`}
            >
              Manual self-report
            </button>
          </div>

          {mode === "webcam" ? (
            <OpticalScanner
              key={`wc-${manualKey}`}
              onComplete={({ metrics: m }) => {
                if (m.length === 0) return;
                (window as unknown as { __ocuconStopCamera?: () => void }).__ocuconStopCamera?.();
                setManualInputs(null);
                setMetrics(m);
                goTo("result");
              }}
            />
          ) : (
            <ManualOpticalForm
              key={`man-${manualKey}`}
              onComplete={(m, inputs) => {
                setManualInputs(inputs);
                setMetrics(m);
                goTo("result");
              }}
            />
          )}

          <button
            type="button"
            onClick={() => goTo("triage")}
            className="mt-4 text-sm text-slate-500 underline-offset-2 transition hover:text-cyan-300 hover:underline"
          >
            ← back to emergency-triage check
          </button>
          <DecisionSupportDisclaimer compact className="mt-4" />
        </div>
      </Shell>
    );
  }

  /* ------------------------- STEP C: RESULT ------------------------- */
  const r = result;

  // G1 handoff: an override that forces the emergency pathway (triage or the
  // unequal/absent-pupil hard sign) becomes a SCREEN, never a mild result.
  if (r && r.outcome === "emergency-override") {
    return (
      <Shell step={3} title="Result · emergency escalation" showSteps={false}>
        <EmergencyStop
          criteria={[...r.emergency.criteria, ...triageLabels]}
          reasons={overrideReasons}
          informationalGrade={r.grade.title}
          onRestart={resetAll}
        />
      </Shell>
    );
  }

  const grade = r?.grade ?? null;
  const protocol = r?.protocol ?? null;
  const tone = protocol ? PROTOCOL_LABEL[protocol.id].tone : "slate";
  const toneCls: Record<string, string> = {
    emerald: "border-emerald-500/40 bg-emerald-500/5 text-emerald-300",
    amber: "border-amber-500/40 bg-amber-500/5 text-amber-300",
    red: "border-red-500/60 bg-red-950/30 text-red-300",
  };
  const toneTitleCls: Record<string, string> = {
    emerald: "text-emerald-300",
    amber: "text-amber-300",
    red: "text-red-300",
  };
  const indexLabel =
    r?.basis === "blended"
      ? "Combined index (symptoms 40% + optical 60%)"
      : r?.basis === "symptom"
        ? "Symptom index"
        : "Composite optical deviation";
  const noSymptomsOutcome = r?.outcome === "no-symptoms-reported";

  return (
    <Shell step={3} title="Step C · Grade + next-step protocol">
      <div className="mx-auto max-w-2xl">
        {r && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Chip tone="cyan">engine: merged ({r.basis})</Chip>
            <Chip tone={r.outcome === "graded" ? "slate" : "amber"}>{r.outcomeLabel}</Chip>
            {r.noSameDayReturnPlay && <Chip tone="red">no same-day return to play</Chip>}
            {r.overrides.length > 0 && (
              <Chip tone="amber">
                {r.overrides.length} override{r.overrides.length > 1 ? "s" : ""} applied
              </Chip>
            )}
          </div>
        )}

        {/* No-symptoms outcome (item 7) — never presented as a mild grade. */}
        {noSymptomsOutcome && r && (
          <div className="rounded-2xl border-2 border-sky-500/40 bg-sky-500/5 p-6">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">Screening outcome</p>
            <p className="mt-2 text-2xl font-bold text-sky-300">{r.outcomeLabel}</p>
            {r.outcomeDetail && <p className="mt-2 text-sm leading-relaxed text-slate-300">{r.outcomeDetail}</p>}
          </div>
        )}

        {grade && !noSymptomsOutcome && (
          <div className={`rounded-2xl border-2 p-6 text-center ${toneCls[tone]}`}>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">Injury-grade estimate</p>
            <p className={`mt-2 text-4xl font-bold ${toneTitleCls[tone]}`}>{grade.title}</p>
            <p className="mt-2 text-sm font-medium text-slate-400">
              {indexLabel}{" "}
              <span className="font-mono text-lg font-bold text-slate-200">{r?.composite ?? grade.score}</span>
              /100
            </p>
            <div className="mx-auto mt-4 grid max-w-md grid-cols-3 gap-3 text-center">
              {GRADE_SCHEME.map((g) => (
                <div
                  key={g.grade}
                  className={`rounded-lg border p-2 text-xs ${
                    g.grade === grade.grade ? "border-current bg-black/20 font-bold" : "border-slate-800 text-slate-600"
                  }`}
                >
                  <span className="block font-mono text-lg">{g.grade}</span>
                  <span className="capitalize">{g.label}</span>
                  <span className="mt-0.5 block text-[10px] opacity-70">{g.range}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Hard overrides applied (item 14 / G1 handoff) — always explained. */}
        {r && r.overrides.length > 0 && (
          <div className="mt-4 rounded-2xl border-2 border-amber-500/50 bg-amber-950/20 p-5">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
              ⚠ Override applied — the grade below is the post-override minimum
            </p>
            <ul className="mt-3 space-y-3">
              {r.overrides.map((o: AppliedOverride) => (
                <li key={o.rule} className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                  <p className="text-sm font-bold text-amber-200">
                    {o.rule}
                    {o.minGrade ? ` → Grade ${o.minGrade} minimum` : ""}
                    {o.noSameDayReturnPlay ? " · no same-day return to play" : ""}
                  </p>
                  <p className="mt-1 text-xs text-amber-100/90">Finding: {o.finding}</p>
                  <p className="mt-1 text-xs leading-relaxed text-amber-100/80">{o.reason}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Protocol output */}
        {protocol && (
          <div className={`mt-4 rounded-2xl border-2 p-6 ${toneCls[tone]}`}>
            <div className="flex items-start gap-3">
              <span className="mt-0.5 text-2xl">{PROTOCOL_LABEL[protocol.id].icon}</span>
              <div>
                <p className="text-lg font-bold">{protocol.title}</p>
                <p className="mt-1 text-sm leading-relaxed opacity-90">{protocol.summary}</p>
              </div>
            </div>
            <ol className="mt-4 space-y-2.5">
              {protocol.steps.map((s, i) => (
                <li key={i} className="flex items-start gap-3 text-sm text-slate-200">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current font-mono text-[10px]">
                    {i + 1}
                  </span>
                  <span className="leading-relaxed">{s}</span>
                </li>
              ))}
            </ol>
            {r?.protocolBasis !== "grade" && (
              <p className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs leading-relaxed text-red-100">
                <strong>Override active:</strong> the protocol came from the {r?.protocolBasis} rule, not from the
                optical grade alone.
              </p>
            )}
          </div>
        )}

        {/* Transparent metric drivers */}
        {r && r.grade.drivers.length > 0 && (
          <div className="mt-6">
            <p className="mb-3 text-sm font-bold uppercase tracking-widest text-slate-500">What drove this estimate</p>
            <div className="space-y-3">
              {r.grade.drivers.map((m) => (
                <MetricBar key={m.name} metric={m} />
              ))}
            </div>
            {r.grade.contributions.length > 0 && (
              <div className="mt-4 space-y-1.5 rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-400">
                <p className="font-semibold text-slate-300">Grading model (weighted composite, weighted average)</p>
                {r.grade.contributions.map((c) => (
                  <p key={c.metric} className="flex items-center justify-between gap-2">
                    <span className="capitalize">
                      {METRIC_META[c.metric].label.replace(" heuristic", "").replace(" proxy", "")}
                    </span>
                    <span className="font-mono">
                      {Math.round(c.weight * 100)}% weight × {Math.round(c.value)} = {Math.round(c.contribution * 10) / 10}
                    </span>
                  </p>
                ))}
                <p className="mt-2 flex items-center justify-between border-t border-slate-800 pt-2 font-semibold text-slate-200">
                  <span>Optical composite (rounded)</span>
                  <span className="font-mono">{r.opticalComposite ?? r.grade.score} / 100</span>
                </p>
              </div>
            )}
          </div>
        )}

        {/* Source + confidence */}
        {r && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Chip tone="cyan">
              {mode === "webcam" ? "source: on-device webcam (frames stay local)" : "source: manual self-report"}
            </Chip>
            {r.metrics.map((m) => (
              <Chip key={m.name} tone={m.confidence === "low" ? "amber" : "slate"}>
                {m.name} · {m.confidence}
              </Chip>
            ))}
          </div>
        )}

        {/* Actions */}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={resetAll}
            className="rounded-lg border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-300 transition hover:border-slate-500"
          >
            ← Start a new assessment
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-300 transition hover:border-slate-500"
          >
            Print / save report
          </button>
        </div>

        <DecisionSupportDisclaimer className="mt-6" />
      </div>
    </Shell>
  );
}

/* ------------------------------------------------------------------ */
/* Emergency screen (items 5 + G1 handoff)                             */
/* ------------------------------------------------------------------ */

function EmergencyStop({
  criteria,
  reasons,
  informationalGrade,
  onRestart,
}: {
  criteria: string[];
  reasons: string[];
  informationalGrade?: string;
  onRestart: () => void;
}) {
  const items = Array.from(new Set(criteria.filter(Boolean)));
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border-2 border-red-500/60 bg-red-950/40 p-6 sm:p-8">
      <p className="text-center text-4xl">🚨</p>
      <h2 className="mt-4 text-center text-2xl font-extrabold text-red-100">Emergency escalation required</h2>
      <p className="mt-3 text-center text-sm font-semibold leading-relaxed text-red-100">
        Do not continue the test. Do not return the athlete to play. Activate your emergency action plan (EAP) and get
        emergency evaluation now.
      </p>
      <a
        href="tel:911"
        className="mt-6 flex w-full items-center justify-center rounded-xl bg-red-600 px-6 py-4 text-lg font-extrabold text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500"
      >
        Call 911
      </a>
      <div className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-100">
        <p className="font-bold">Activate EAP — emergency action plan</p>
        <p className="mt-1 text-xs leading-relaxed text-red-100/90">
          Follow your site's EAP: emergency services, on-site physician/AT, spine precautions if indicated, and continuous
          observation — do not leave the athlete unattended.
        </p>
      </div>

      {items.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-bold uppercase tracking-widest text-red-300">Criteria present</p>
          <ul className="mt-2 space-y-1.5">
            {items.map((c) => (
              <li key={c} className="flex items-start gap-2 text-sm text-red-100">
                <span className="mt-0.5 text-red-400">●</span>
                <span className="min-w-0">{c}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {reasons.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-bold uppercase tracking-widest text-red-300">Why this screen appeared</p>
          <ul className="mt-2 space-y-2">
            {reasons.map((reason) => (
              <li key={reason} className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs leading-relaxed text-red-100">
                {reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {informationalGrade && (
        <p className="mt-4 rounded-lg border border-red-500/40 bg-black/20 p-3 text-xs leading-relaxed text-red-100/90">
          Grade estimate on record (informational only): <strong>{informationalGrade}</strong> — it does not modify this
          escalation and is never shown as a mild, sideline-continuation result.
        </p>
      )}

      <button
        type="button"
        onClick={onRestart}
        className="mt-5 w-full rounded-xl border border-slate-700 px-6 py-3 text-sm font-semibold text-slate-300 transition hover:border-slate-500"
      >
        Start a new assessment
      </button>
      <DecisionSupportDisclaimer compact className="mt-4" />
    </div>
  );
}

/* -------------------------------------------------------------- */

function Shell({
  step,
  title,
  showSteps = true,
  children,
}: {
  step: number;
  title: string;
  showSteps?: boolean;
  children: ReactNode;
}) {
  const steps = [
    { n: 1, label: "Emergency triage" },
    { n: 2, label: "Optical assessment" },
    { n: 3, label: "Grade + protocol" },
  ];
  return (
    <div className="min-h-dvh overflow-x-hidden bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950/90">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-4 py-4">
          <a href="/" className="flex min-w-0 shrink items-center gap-2" aria-label={`${BRAND} home`}>
            <BrandMark className="h-8 w-8" />
            <BrandWordmark className="text-base sm:text-lg" />
          </a>
          <a href="/" className="shrink-0 text-sm text-slate-300 transition hover:text-cyan-300">
            ← landing
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-3 py-6 sm:px-4">
        {/* ITEM 21: wraps instead of overflowing at 320–430 px (no horizontal scroll) */}
        {showSteps && (
          <div className="mb-5 flex flex-wrap items-center gap-x-2 gap-y-2 sm:gap-x-3">
            {steps.map((s, i) => (
              <div key={s.n} className="flex shrink-0 items-center gap-2 sm:gap-3">
                <StepBadge n={s.n} active={i + 1 === step} done={i + 1 < step} />
                <span
                  className={`text-[11px] font-semibold sm:text-xs ${
                    i + 1 === step ? "text-slate-100" : "text-slate-600"
                  }`}
                >
                  {s.label}
                </span>
                {i < steps.length - 1 && <span className="hidden h-px w-3 bg-slate-700 sm:block sm:w-4" />}
              </div>
            ))}
          </div>
        )}
        <h1 className="mb-4 text-lg font-bold text-slate-100 sm:text-xl">{title}</h1>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
