import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  evaluate,
  WEIGHTS,
  BANDS,
  bandFor,
  type ConfounderInput,
  type MetricInput,
  type TriageInput,
} from "~/lib/scoring";

export const Route = createFileRoute("/assess")({
  component: Assess,
});

// ---------------------------------------------------------------------------
// Field model: shows per-modality structured inputs with sensible baselines/SD.
// ---------------------------------------------------------------------------
type Field = { id: string } & MetricInput;

const INITIAL_FIELDS: Field[] = [
  // OCULOMOTOR (0.30)
  { id: "saccade_dysmetria", modality: "oculomotor", kind: "oculomotor", label: "Saccadic dysmetria index", observed: 4, baseline: 2, baselineSd: 1, direction: "increase" },
  { id: "pupil", modality: "oculomotor", kind: "pupil", label: "Pupil reactivity deviation", observed: 3, baseline: 2, baselineSd: 1, direction: "increase" },
  // qEEG (0.25)
  { id: "qeg_gamma", modality: "qEEG", kind: "qEEG_power", label: "qEEG power shift (acute)", observed: 6, baseline: 3, baselineSd: 1.2, direction: "increase" },
  // VOICE (0.20)
  { id: "acoustic_speed", modality: "voice", kind: "acoustic_speed", label: "Acoustic processing latency", observed: 4.5, baseline: 3, baselineSd: 0.7, direction: "increase" },
  // COGNITIVE (0.25)
  { id: "voms", modality: "cognitive", kind: "voms", label: "VOMS symptom spike", observed: 6, baseline: 2, baselineSd: 1, direction: "increase" },
  { id: "executive", modality: "cognitive", kind: "executive_trajectory", label: "Executive-function trajectory", finding: "progressive decay over multi-year logs" },
];

const MODALITY_ORDER: MetricInput["modality"][] = ["oculomotor", "qEEG", "cognitive", "voice"];

const MODALITY_LABEL: Record<MetricInput["modality"], string> = {
  oculomotor: "Oculomotor & Pupil (0.30)",
  qEEG: "Quantitative EEG (0.25)",
  cognitive: "Neurocognitive Baseline (0.25)",
  voice: "Voice / Acoustic (0.20)",
};

function numOrUndef(v: string): number | undefined {
  if (v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function Assess() {
  const [fields, setFields] = useState<Field[]>(INITIAL_FIELDS.map((f) => ({ ...f })));
  const [phq9, setPhq9] = useState("");
  const [gad7, setGad7] = useState("");
  const [triage, setTriage] = useState<TriageInput>({
    locOver1min: false,
    gcsUnder13: false,
    worseningDiplopia: false,
    severeCervicalTenderness: false,
  });
  const [result, setResult] = useState<ReturnType<typeof evaluate> | null>(null);
  const [invalid, setInvalid] = useState<string[]>([]);

  const setField = (id: string, patch: Partial<Field>) =>
    setFields((fs) => fs.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  const run = () => {
    const errs: string[] = [];
    fields.forEach((f) => {
      if (f.observed === undefined && f.finding === undefined) {
        errs.push(`"${f.label}" needs a value or a clinical finding.`);
      }
    });
    if (errs.length > 0) {
      setInvalid(errs);
      setResult(null);
      return;
    }
    setInvalid([]);
    const conf: ConfounderInput = {
      phq9: numOrUndef(phq9),
      gad7: numOrUndef(gad7),
    };
    const res = evaluate(fields, conf, triage);
    setResult(res);
  };

  const reset = () => {
    setFields(INITIAL_FIELDS.map((f) => ({ ...f })));
    setPhq9("");
    setGad7("");
    setTriage({ locOver1min: false, gcsUnder13: false, worseningDiplopia: false, severeCervicalTenderness: false });
    setResult(null);
    setInvalid([]);
  };

  const bandColor = result ? BANDS[result.band].color : "";

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-semibold">
            <span className="rounded bg-sky-600 px-1.5 py-0.5 text-white">N</span>
            NeuroPulse AI
          </Link>
          <span className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            Multimodal Risk Fusion Engine
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Multimodal Risk Fusion Scoring Tool</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600 dark:text-slate-300">
          Enter structured metrics across the four modalities. The engine runs the three-phase pipeline
          and applies emergency-triage rules first.
        </p>

        {/* Emergency triage */}
        <section className="mt-6 rounded-xl border border-red-200 bg-red-50 p-5 dark:border-red-900 dark:bg-red-950/40">
          <h2 className="flex items-center gap-2 text-base font-semibold text-red-700 dark:text-red-300">
            <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
              <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 6a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 6Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clipRule="evenodd" />
            </svg>
            Emergency-Triage Screen — checked FIRST
          </h2>
          <p className="mt-1 text-xs text-red-700/80 dark:text-red-300/80">
            Any of the following overrides the computed score and requires immediate escalation.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {(
              [
                ["locOver1min", "Loss of consciousness > 1 min"],
                ["gcsUnder13", "Glasgow Coma Scale < 13"],
                ["worseningDiplopia", "Worsening diplopia"],
                ["severeCervicalTenderness", "Severe cervical spine tenderness"],
              ] as [keyof TriageInput, string][]
            ).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={triage[key]}
                  onChange={(e) => setTriage((t) => ({ ...t, [key]: e.target.checked }))}
                  className="h-4 w-4 rounded border-red-300 text-red-600 focus:ring-red-500"
                />
                {label}
              </label>
            ))}
          </div>
        </section>

        {/* Metrics */}
        {MODALITY_ORDER.map((mod) => {
          const group = fields.filter((f) => f.modality === mod);
          if (group.length === 0) return null;
          return (
            <section key={mod} className="mt-8">
              <h2 className="text-lg font-semibold">{MODALITY_LABEL[mod]}</h2>
              <div className="mt-3 grid gap-4 md:grid-cols-2">
                {group.map((f) => (
                  <div key={f.id} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">{f.label}</span>
                      <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        {f.direction === "decrease" ? "lower = worse" : "higher = worse"}
                      </span>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <FieldInput label="Observed" value={f.observed?.toString() ?? ""} onChange={(v) => setField(f.id, { observed: numOrUndef(v) })} />
                      <FieldInput label="Baseline" value={f.baseline?.toString() ?? ""} onChange={(v) => setField(f.id, { baseline: numOrUndef(v) })} />
                      <FieldInput label="Baseline SD" value={f.baselineSd?.toString() ?? ""} onChange={(v) => setField(f.id, { baselineSd: numOrUndef(v) })} />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}

        {/* Free-text finding for executive trajectory */}
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Clinical finding (free-text)</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Used when a scalar baseline isn't meaningful — e.g. multi-year trajectory, neurobehavioral
            volatility. Abnormal keywords (decay, ataxia, volatility…) flag the metric.
          </p>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <span className="text-sm font-medium">Executive-function trajectory (TES/CTE)</span>
              <input
                value={fields.find((f) => f.id === "executive")?.finding ?? ""}
                onChange={(e) => setField("executive", { finding: e.target.value })}
                placeholder="e.g. progressive decay over multi-year logs"
                className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>
        </section>

        {/* Confounders */}
        <section className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-5 dark:border-amber-900 dark:bg-amber-950/40">
          <h2 className="text-base font-semibold text-amber-800 dark:text-amber-200">Confounder Screen (PHQ-9 / GAD-7)</h2>
          <p className="mt-1 text-xs text-amber-800/80 dark:text-amber-200/80">
            Scores ≥10 activate the affective-distress attribution filter.
          </p>
          <div className="mt-3 grid max-w-md grid-cols-2 gap-3">
            <FieldInput label="PHQ-9" value={phq9} onChange={setPhq9} />
            <FieldInput label="GAD-7" value={gad7} onChange={setGad7} />
          </div>
        </section>

        {invalid.length > 0 && (
          <div className="mt-6 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300">
            <strong>Please correct the following:</strong>
            <ul className="mt-1 list-inside list-disc">
              {invalid.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <button
            onClick={run}
            className="inline-flex items-center justify-center rounded-lg bg-sky-600 px-6 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-sky-700"
          >
            Run Risk Assessment
          </button>
          <button
            onClick={reset}
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-6 py-3 text-base font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Reset
          </button>
        </div>

        {/* RESULTS */}
        {result && (
          <Results result={result} bandColor={bandColor} setResult={setResult} />
        )}

        {/* Disclaimer */}
        <div className="mt-10 rounded-lg border border-slate-200 bg-white p-5 text-xs leading-relaxed text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          <strong className="text-slate-600 dark:text-slate-300">SaMD decision-support — not a diagnosis.</strong>{" "}
          This tool is decision support for licensed athletic trainers, neurologists, and sports-medicine
          physicians. It is not a direct legal diagnosis and not a substitute for clinical judgment or
          emergency care. {" "}
          <strong className="text-red-600 dark:text-red-400">Emergency-triage criteria always override the computed score.</strong>{" "}
          Any patient meeting a triage criterion should be escalated to acute care immediately.
        </div>
      </main>
    </div>
  );
}

function FieldInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</span>
      <input
        type="number"
        value={value}
        step="any"
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
      />
    </label>
  );
}

// ---------------------------------------------------------------------------
// Results rendering
// ---------------------------------------------------------------------------
function Results({
  result,
  bandColor,
  setResult,
}: {
  result: ReturnType<typeof evaluate>;
  bandColor: string;
  setResult: (r: ReturnType<typeof evaluate> | null) => void;
}) {
  return (
    <div id="results" className="mt-10 space-y-6">
      {/* Emergency override */}
      {result.triage.triggered && (
        <div className="rounded-xl border-2 border-red-600 bg-red-50 p-6 dark:bg-red-950/60">
          <div className="flex flex-wrap items-center gap-3">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-8 w-8 animate-pulse text-red-600">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
            </svg>
            <div>
              <h2 className="text-xl font-bold text-red-700 dark:text-red-300">EMERGENCY TRIAGE REQUIRED</h2>
              <p className="text-sm text-red-700/90 dark:text-red-300/90">
                Immediate escalation to emergency evaluation is recommended. This overrides the computed score.
              </p>
            </div>
          </div>
          <ul className="mt-3 list-inside list-disc text-sm text-red-700 dark:text-red-300">
            {result.triage.triggeredItems.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Composite score */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">Composite Risk Score</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Weighted multimodal fusion (0.00–1.00)</p>
          </div>
          <div className={`${bandColor} rounded-lg px-5 py-3 text-center text-white shadow`}>
            <div className="text-3xl font-bold tabular-nums">{result.phase3.composite.toFixed(2)}</div>
            <div className="text-xs font-semibold uppercase tracking-wide">{result.band} band</div>
          </div>
        </div>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{result.summary}</p>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {result.phase3.contributions.map((c) => (
            <div key={c.modality} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span className="capitalize">{c.modality}</span>
                <span>w {c.weight.toFixed(2)}</span>
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-slate-800 dark:text-slate-100">
                {(c.weight * c.rawScore).toFixed(2)}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                <div className={`h-full ${c.rawScore > 0.8 ? "bg-red-500" : c.rawScore > 0.5 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${c.rawScore * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Phase 3 breakdown */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <h2 className="text-lg font-semibold">Phase 3 — How the score was computed</h2>
        <div className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300">
          <p>
            Raw composite (before confounder filter):{" "}
            <strong className="tabular-nums">{result.phase3.rawComposite.toFixed(2)}</strong>
          </p>
          {result.phase2.confounderActive && (
            <p className="text-amber-700 dark:text-amber-300">
              Minus affective-distress attribution:{" "}
              <strong className="tabular-nums">−{(result.phase3.affectiveAttribution * 100).toFixed(0)}%</strong>
            </p>
          )}
          <p>
            Final composite:{" "}
            <strong className="tabular-nums">{result.phase3.composite.toFixed(2)}</strong> →{" "}
            <strong>{result.band} ({BANDS[bandFor(result.phase3.composite)].label})</strong>
          </p>
        </div>
      </section>

      {/* Phase 1 Z-scores */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <h2 className="text-lg font-semibold">Phase 1 — Baseline Z-scores</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {result.phase1.flaggedCount} of {result.phase1.totalCount} metrics flagged (|Z| &gt; 1.96, p &lt; 0.05)
        </p>
        <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {result.phase1.zScores.map((r) => (
            <div key={r.metric.id} className="flex items-start justify-between gap-4 py-2.5">
              <div>
                <div className="flex items-center gap-2 text-sm font-medium">
                  {r.metric.label}
                  {r.flagged ? (
                    <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-700 dark:bg-red-900 dark:text-red-300">flagged</span>
                  ) : (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300">normal</span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{r.note}</p>
              </div>
              <div className="shrink-0 text-right">
                <div className={`text-sm font-bold tabular-nums ${r.flagged ? "text-red-600 dark:text-red-400" : "text-slate-500 dark:text-slate-400"}`}>
                  {r.z === null ? "—" : `Z ${r.z >= 0 ? "+" : ""}${r.z.toFixed(2)}`}
                </div>
                <div className="text-[10px] uppercase tracking-wide text-slate-400">
                  {r.acuteHint && r.chronicHint
                    ? "acute + chronic"
                    : r.acuteHint
                    ? "acute signal"
                    : r.chronicHint
                    ? "chronic/TES signal"
                    : "—"}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Phase 2 attribution */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <h2 className="text-lg font-semibold">Phase 2 — Acute / Chronic &amp; Confounder Attribution</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold text-sky-700 dark:text-sky-300">Acute indicators (0–14 day)</h3>
            {result.phase2.acute.length === 0 ? (
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">None flagged.</p>
            ) : (
              <ul className="mt-1 list-inside list-disc text-sm text-slate-600 dark:text-slate-300">
                {result.phase2.acute.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="text-sm font-semibold text-violet-700 dark:text-violet-300">Chronic / TES-CTE trajectory</h3>
            {result.phase2.chronic.length === 0 ? (
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">None flagged.</p>
            ) : (
              <ul className="mt-1 list-inside list-disc text-sm text-slate-600 dark:text-slate-300">
                {result.phase2.chronic.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className={`mt-4 rounded-lg p-4 text-sm ${result.phase2.confounderActive ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" : "bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300"}`}>
          {result.phase2.attributionNote}
        </div>
      </section>

      <button
        onClick={() => {
          setResult(null);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-6 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        Run a new assessment
      </button>
    </div>
  );
}
