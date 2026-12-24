import { useMemo, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  CONSUMER_RED_FLAGS,
  SYMPTOM_ITEMS,
  SYMPTOM_PROMPT,
  SYMPTOM_SCALE,
  runMergedAssessment,
  type ConsumerRedFlagKey,
  type MergedAssessmentResult,
  type SymptomKey,
  type SymptomScores,
} from "~/lib/mergedEngine";
import { GRADE_SCHEME } from "~/lib/concussion";
import { BrandMark, BrandWordmark, Chip, SiteFooter, StepBadge } from "~/components/ui";
import { BRAND, siteUrl } from "~/lib/brand";

const TITLE = `Self-screen — ${BRAND}`;
const DESCRIPTION =
  `A ${BRAND} consumer self-screen: rate your symptoms and answer the red-flag questions to see a screening ` +
  `outcome. Self-screening only, not a medical device, and not a diagnosis.`;

export const Route = createFileRoute("/screen")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: siteUrl("/screen") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
    ],
  }),
  component: ScreenRoute,
});

/* ------------------------------------------------------------------ */
/* Consumer self-screen copy (exact strings — see Phase 2 task §7–§8)  */
/* ------------------------------------------------------------------ */
/** Persistent top banner carried on every step (NCP A.8, verbatim). */
export const SCREEN_TOP_BANNER =
  "Not a medical device. For self-screening only. In an emergency, call 911 immediately.";
/**
 * Explicit-send consent line shown before any transmission (task §7).
 * ITEM 15: this copy must describe the REAL request body, which is
 * `{ symptoms, triage: { consumerRedFlags } }` only — 22 symptom ratings plus
 * the red-flag answers. No composite / index / grade is transmitted (the server
 * computes those from the ratings it receives).
 */
export const SEND_CONSENT =
  "Send my results to SafeNoggin? This transmits exactly: your 22 symptom ratings (each 0–6) and your red-flag answers. Nothing else is sent — no name, no email, no camera data, no device identifiers, and no computed score. Transmission is user-initiated — nothing is sent automatically and nothing leaves this device unless you confirm.";
/** Device-local default + exactly-what-is-sent statement (task §8, item 15). */
export const PRIVACY_STATEMENT =
  "Privacy — device-local by default: everything you enter is processed on this device and nothing is transmitted unless you choose to send. If you choose to send, exactly your 22 symptom ratings and your red-flag answers are transmitted to the SafeNoggin engine API — nothing else: no name, no email, no camera data, no device identifiers, and no computed score or grade. Sending happens only when you explicitly confirm.";
/** Line items for the small-print / terms area (task §8, required strings). */
export const TERMS_LINES = [
  "Not a medical device.",
  "For self-screening only.",
  "Does not replace evaluation by a healthcare professional.",
  "Must NOT be used for return-to-play or return-to-activity decisions.",
];
/** Results-surface disclaimers — shown on every result, whatever the grade. */
export const SELF_SCREENING_GUIDANCE = [
  "This is a self-screening aid only — not a diagnosis. Share these results with a healthcare professional.",
  "Must NOT be used for return-to-play or return-to-activity decisions.",
  "If symptoms worsen or new red-flag symptoms appear, seek emergency care immediately.",
];

/**
 * ITEM 6 — grade-specific next steps.
 *
 * The bullets below are chosen from the GRADED ENGINE RESPONSE (`outcome` and
 * `grade.grade`), so a severe result and a no-symptoms result can never show
 * the same advice. `nextStepsFor()` is the only chooser; do not inline a fixed
 * bullet list in the results JSX again.
 */
export const GRADE_3_NEXT_STEPS = [
  "Get evaluated by a healthcare professional today — do not wait to see whether symptoms settle.",
  "Go to the emergency department (or call 911) if anything worsens: repeated vomiting, worsening headache, drowsiness or confusion, weakness, numbness, slurred speech, unequal pupils or a seizure.",
  "Do not play, practise or train — no return to sport or activity today.",
  "Follow up with a clinician urgently and share these results with them.",
];
export const GRADE_2_NEXT_STEPS = [
  "See a healthcare professional within 24–48 hours and share these results with them.",
  "Rest: avoid physical and mental exertion for now.",
  "Monitor for worsening — if any symptom gets worse, or a red flag appears, seek care immediately.",
  "No same-day return to play, practice or activity; do not return until a clinician clears you.",
];
export const GRADE_1_NEXT_STEPS = [
  "Keep monitoring — symptoms can appear or change over the next few hours.",
  "Re-check with this self-screen (or a clinician) if any symptom appears or gets worse.",
  "Seek care promptly if anything worsens or a red-flag symptom appears.",
];
export const NO_SYMPTOMS_NEXT_STEPS = [
  "No symptoms were reported, so there is nothing to grade — keep monitoring anyway.",
  "Re-check if any symptom appears later today or tomorrow; symptoms after a head impact can be delayed.",
  "Seek care right away if a symptom appears and worsens, or if a red-flag symptom appears.",
];

/** Pick the next-step bullets from the engine result (item 6). */
export function nextStepsFor(result: MergedAssessmentResult | null): string[] {
  if (!result) return GRADE_1_NEXT_STEPS;
  if (result.outcome === "no-symptoms-reported") return NO_SYMPTOMS_NEXT_STEPS;
  if (result.outcome === "emergency-override" || result.grade.grade >= 3) return GRADE_3_NEXT_STEPS;
  if (result.grade.grade === 2) return GRADE_2_NEXT_STEPS;
  return GRADE_1_NEXT_STEPS;
}

/* ------------------------------------------------------------------ */
/* Cognitive battery spec — NeuroCheck Pro Section A.4 (verbatim)      */
/* ------------------------------------------------------------------ */
const WORD_LIST = ["candle", "paper", "sugar", "wagon", "finger"]; // example list A.4
const DIGIT_SEQUENCES = ["2-9-4", "5-1-8-3", "7-2-9-4-6", "4-8-1-5-9-2"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function normalizedWords(raw: string): string[] {
  return raw
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((w) => w.replace(/[^a-z]/g, ""))
    .filter((w) => w.length > 0);
}
function recallScore(raw: string): number {
  const seen = new Set<string>();
  let score = 0;
  for (const w of normalizedWords(raw)) {
    if (WORD_LIST.includes(w) && !seen.has(w)) {
      seen.add(w);
      score += 1;
    }
  }
  return Math.min(5, score);
}
function digitsScore(raw: string, sequence: string): number {
  return raw.replace(/[^0-9]/g, "") === sequence.split("-").reverse().join("") ? 1 : 0;
}
/** Percent bar tone per NCP A.4: ≥80 emerald, ≥50 amber, else red. */
function barTone(pct: number): string {
  return pct >= 80 ? "bg-emerald-500" : pct >= 50 ? "bg-amber-500" : "bg-red-500";
}
/**
 * Score bar. ITEM 9: `pending` renders the bar with NO score at all — used for
 * the recall items, whose score is only computed and revealed on submit.
 */
function ScoreBar({
  score,
  max,
  label,
  pending = false,
}: {
  score: number;
  max: number;
  label: string;
  pending?: boolean;
}) {
  const pct = pending ? 0 : Math.round((score / max) * 100);
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-200">{label}</p>
        {pending ? (
          <p className="text-xs text-slate-500">score revealed after you submit</p>
        ) : (
          <p className="font-mono text-sm font-bold text-slate-100">
            {score}
            <span className="text-xs font-normal text-slate-500">/{max}</span>
          </p>
        )}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
        <div className={`h-full ${barTone(pct)} rounded-full transition-all duration-500`} style={{ width: `${pct}%` }} />
      </div>
      <p className="sr-only" aria-live="polite">
        {pending ? `${label}: not submitted yet` : `${label}: ${score} of ${max}`}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Flow                                                                */
/* ------------------------------------------------------------------ */
type Step = "redflag" | "symptoms" | "cognitive" | "eye" | "results" | "emergency";
type PupilPick = "Normal" | "Asymmetric" | "skipped";
type PursuitPick = "Smooth" | "Jerky" | "skipped";

const STEP_LABELS: { n: number; label: string }[] = [
  { n: 1, label: "Red-flag check" },
  { n: 2, label: "Symptoms" },
  { n: 3, label: "Cognitive battery" },
  { n: 4, label: "Eye & gaze" },
  { n: 5, label: "Results" },
];
const STEP_TITLES: Record<Step, string> = {
  redflag: "Step 1 · Red-flag check",
  symptoms: "Step 2 · Symptom checklist",
  cognitive: "Step 3 · Cognitive battery",
  eye: "Step 4 · Eye & gaze (optional)",
  results: "Step 5 · Results",
  emergency: "Emergency",
};
const GRADE_TONE: Record<number, { card: string; text: string }> = {
  1: { card: "border-emerald-500/40 bg-emerald-500/5", text: "text-emerald-300" },
  2: { card: "border-amber-500/40 bg-amber-500/5", text: "text-amber-300" },
  3: { card: "border-red-500/40 bg-red-500/5", text: "text-red-300" },
};
const emptyRedFlags = (): Record<ConsumerRedFlagKey, boolean> =>
  Object.fromEntries(CONSUMER_RED_FLAGS.map((f) => [f.key, false])) as Record<ConsumerRedFlagKey, boolean>;

function ScreenRoute() {
  const [step, setStep] = useState<Step>("redflag");
  const [redFlags, setRedFlags] = useState<Record<ConsumerRedFlagKey, boolean>>(emptyRedFlags);
  const [noneOfAbove, setNoneOfAbove] = useState(false);
  const [symptoms, setSymptoms] = useState<SymptomScores>({});
  // Cognitive battery (display-only; never scored into the grade).
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");
  const [weekday, setWeekday] = useState("");
  const [recall, setRecall] = useState("");
  const [digits, setDigits] = useState<string[]>(DIGIT_SEQUENCES.map(() => ""));
  const [delayed, setDelayed] = useState("");
  // ITEM 9 — the word list is only visible in the study phase; the recall phase
  // hides it and the recall scores are stored on submit (never per keystroke).
  const [recallPhase, setRecallPhase] = useState<"study" | "recall">("study");
  const [immediateScore, setImmediateScore] = useState<number | null>(null);
  const [delayedScore, setDelayedScore] = useState<number | null>(null);
  // Eye & gaze (optional; display-only; no camera — no getUserMedia in this step).
  const [pupils, setPupils] = useState<PupilPick>("skipped");
  const [pursuit, setPursuit] = useState<PursuitPick>("skipped");
  // Explicit-send state (nothing transmitted unless the user confirms).
  const [sendState, setSendState] = useState<"idle" | "consent" | "sending" | "sent" | "error">("idle");
  const [sendResponse, setSendResponse] = useState<Record<string, unknown> | null>(null);
  const [sendError, setSendError] = useState("");

  const ratedCount = SYMPTOM_ITEMS.filter((i) => typeof symptoms[i.key] === "number").length;
  const anyRedFlag = CONSUMER_RED_FLAGS.some((f) => redFlags[f.key] === true);
  const flaggedItems = CONSUMER_RED_FLAGS.filter((f) => redFlags[f.key] === true);

  // Merged engine result — computed client-side only when the results step
  // renders, and only when symptoms are present (runMergedAssessment requires
  // at least one evidence block; the emergency screen never calls it).
  const hasSymptoms = SYMPTOM_ITEMS.some((i) => typeof symptoms[i.key] === "number");
  const result = useMemo(
    () =>
      step === "results" && hasSymptoms
        ? runMergedAssessment({
            emergency: { locOver1Min: false, gcsUnder13: false, worseningDiplopia: false, severeCervicalTenderness: false },
            consumerRedFlags: redFlags,
            metrics: [],
            symptoms,
          })
        : null,
    [step, hasSymptoms, redFlags, symptoms],
  );

  /* ------------ cognitive battery scores (display-only) ------------ */
  // ITEM 8 — `Date.getDay()` is 0 = Sunday … 6 = Saturday, which is exactly the
  // WEEKDAYS order ("Sunday" first). Do NOT offset it: the old
  // `(getDay() + 6) % 7` mapped Monday→"Sunday" and marked the correct day wrong.
  const todayWeekday = WEEKDAYS[new Date().getDay()];
  const now = new Date();
  const orientationScore =
    (year.trim() === String(now.getFullYear()) ? 1 : 0) +
    (month === MONTHS[now.getMonth()] ? 1 : 0) +
    (weekday === todayWeekday ? 1 : 0);
  // ITEM 9 — scores are stored state, set only by the submit buttons below, so
  // typing never re-scores and the number cannot appear before submission.
  const digitsScoreTotal = DIGIT_SEQUENCES.reduce((s, seq, i) => s + digitsScore(digits[i] ?? "", seq), 0);
  const cognitiveComplete = immediateScore !== null && delayedScore !== null;
  const cognitiveTotal = orientationScore + (immediateScore ?? 0) + digitsScoreTotal + (delayedScore ?? 0);

  const resetAll = () => {
    setStep("redflag");
    setRedFlags(emptyRedFlags());
    setNoneOfAbove(false);
    setSymptoms({});
    setYear(""); setMonth(""); setWeekday(""); setRecall("");
    setDigits(DIGIT_SEQUENCES.map(() => "")); setDelayed("");
    setRecallPhase("study"); setImmediateScore(null); setDelayedScore(null);
    setPupils("skipped"); setPursuit("skipped");
    setSendState("idle"); setSendResponse(null); setSendError("");
  };

  const sendResults = async () => {
    setSendState("sending");
    setSendError("");
    try {
      const res = await fetch("/api/engine/grade", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symptoms, triage: { consumerRedFlags: redFlags } }),
      });
      const body = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        setSendError(`Send failed (HTTP ${res.status}): ${JSON.stringify(body)}`);
        setSendState("error");
        return;
      }
      setSendResponse(body);
      setSendState("sent");
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Network error — nothing was transmitted.");
      setSendState("error");
    }
  };

  /* ----------------------------- EMERGENCY ----------------------------- */
  if (step === "emergency") {
    return (
      <Shell step={0} title="Stop — seek emergency care" showSteps={false}>
        <div className="mx-auto max-w-2xl rounded-2xl border-2 border-red-500/60 bg-red-950/40 p-8 text-center">
          <p className="text-4xl">🚨</p>
          <h2 className="mt-4 text-3xl font-extrabold text-red-100">Seek Emergency Care Now</h2>
          <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-red-100">
            A red-flag symptom was indicated. This could be a medical emergency. Do not continue with screening.
          </p>
          <ul className="mx-auto mt-5 max-w-md space-y-2 text-left">
            {flaggedItems.map((f) => (
              <li key={f.key} className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-sm text-red-100">
                <span className="mt-0.5 text-red-400">●</span>
                <span>{f.label}</span>
              </li>
            ))}
          </ul>
          <a
            href="tel:911"
            className="mt-6 inline-flex w-full items-center justify-center rounded-xl bg-red-600 px-8 py-4 text-lg font-extrabold text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500"
          >
            Call 911
          </a>
          <button
            type="button"
            onClick={resetAll}
            className="mt-3 w-full rounded-xl border border-slate-700 px-8 py-3 text-sm font-semibold text-slate-300 transition hover:border-slate-500"
          >
            Start over
          </button>
          <p className="mt-5 text-xs leading-relaxed text-red-200/70">
            This self-screen is not a medical device and does not provide a diagnosis. This alert does not replace
            professional medical judgment.
          </p>
        </div>
      </Shell>
    );
  }

  /* --------------------------- STEP 1: RED FLAGS ------------------------ */
  if (step === "redflag") {
    return (
      <Shell step={1} title={STEP_TITLES.redflag}>
        <div className="mx-auto max-w-2xl">
          <p className="text-sm leading-relaxed text-slate-300">
            Check any symptoms that apply right now. If any red-flag symptom is present, screening will stop and you
            will be directed to seek emergency care.
          </p>
          {anyRedFlag && (
            <div className="mt-4 rounded-xl border-2 border-red-500/60 bg-red-950/40 p-4 text-sm font-semibold text-red-100">
              ⚠ A red-flag symptom is selected. Screening stops here — you will be directed to emergency care. Do not
              continue with screening.
            </div>
          )}
          <fieldset className="mt-5">
            <legend className="sr-only">Red-flag symptoms</legend>
            <div className="space-y-2.5">
              {CONSUMER_RED_FLAGS.map((f, i) => {
                const checked = redFlags[f.key] === true;
                return (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => {
                      setNoneOfAbove(false);
                      setRedFlags((prev) => ({ ...prev, [f.key]: !checked }));
                    }}
                    className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                      checked
                        ? "border-red-500/60 bg-red-500/10"
                        : "border-slate-700 bg-slate-900/50 hover:border-slate-500"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                        checked ? "border-red-400 bg-red-500 text-white" : "border-slate-600 text-transparent"
                      }`}
                    >
                      ✓
                    </span>
                    <span className={`text-sm font-medium ${checked ? "text-red-100" : "text-slate-200"}`}>
                      <span className="mr-1.5 font-mono text-xs text-slate-500">{i + 1}.</span>
                      {f.label}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={noneOfAbove}
                onClick={() => {
                  if (noneOfAbove) {
                    setNoneOfAbove(false);
                  } else {
                    setNoneOfAbove(true);
                    setRedFlags(emptyRedFlags());
                  }
                }}
                className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                  noneOfAbove
                    ? "border-emerald-500/60 bg-emerald-500/10"
                    : "border-slate-700 bg-slate-900/50 hover:border-slate-500"
                }`}
              >
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                    noneOfAbove ? "border-emerald-400 bg-emerald-500 text-white" : "border-slate-600 text-transparent"
                  }`}
                >
                  ✓
                </span>
                <span className={`text-sm font-medium ${noneOfAbove ? "text-emerald-100" : "text-slate-200"}`}>
                  None of the above
                </span>
              </button>
            </div>
          </fieldset>
          <button
            type="button"
            disabled={!noneOfAbove && !anyRedFlag}
            onClick={() => setStep(anyRedFlag ? "emergency" : "symptoms")}
            className={`mt-6 w-full rounded-lg px-5 py-3.5 text-sm font-bold transition ${
              !noneOfAbove && !anyRedFlag
                ? "cursor-not-allowed bg-slate-800 text-slate-600"
                : anyRedFlag
                  ? "bg-red-600 text-white hover:bg-red-500"
                  : "bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            }`}
          >
            {anyRedFlag ? "SEEK EMERGENCY CARE — STOP SCREENING →" : "NO RED FLAGS — CONTINUE →"}
          </button>
          {!noneOfAbove && !anyRedFlag && (
            <p className="mt-2 text-center text-xs text-slate-500">Choose a symptom or “None of the above” to continue.</p>
          )}
        </div>
      </Shell>
    );
  }

  /* --------------------------- STEP 2: SYMPTOMS ------------------------ */
  if (step === "symptoms") {
    return (
      <Shell step={2} title={STEP_TITLES.symptoms}>
        <div className="mx-auto max-w-3xl">
          <p className="text-sm leading-relaxed text-slate-300">{SYMPTOM_PROMPT}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {SYMPTOM_SCALE.legend.split(" / ").map((part) => (
              <Chip key={part}>{part}</Chip>
            ))}
          </div>
          <div className="mt-5 space-y-2.5">
            {SYMPTOM_ITEMS.map((item) => {
              const value = symptoms[item.key];
              return (
                <div key={item.key} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3 sm:p-3.5">
                  <p className="text-sm font-semibold text-slate-200">{item.label}</p>
                  <div className="mt-2.5 grid grid-cols-7 gap-1.5 sm:gap-2" role="group" aria-label={`${item.label} rating 0 to 6`}>
                    {Array.from({ length: SYMPTOM_SCALE.max + 1 }, (_, v) => {
                      const active = value === v;
                      return (
                        <button
                          key={v}
                          type="button"
                          aria-pressed={active}
                          aria-label={`${item.label}: ${v} of ${SYMPTOM_SCALE.max}`}
                          onClick={() => setSymptoms((s) => ({ ...s, [item.key]: v as SymptomScores[SymptomKey] }))}
                          className={`h-10 rounded-lg border text-sm font-bold transition sm:h-9 ${
                            active
                              ? "border-cyan-400 bg-cyan-500 text-slate-950"
                              : "border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-200"
                          }`}
                        >
                          {v}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-center text-xs font-semibold text-slate-400" aria-live="polite">
            {ratedCount} of 22 rated
            {ratedCount < SYMPTOM_ITEMS.length
              ? " — Continue stays disabled until every symptom is rated"
              : " — ready to continue"}
          </p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => setStep("redflag")}
              className="rounded-lg border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-300 transition hover:border-slate-500"
            >
              ← Back
            </button>
            <button
              type="button"
              disabled={ratedCount < SYMPTOM_ITEMS.length}
              onClick={() => setStep("cognitive")}
              className={`flex-1 rounded-lg px-5 py-3 text-sm font-bold transition ${
                ratedCount < SYMPTOM_ITEMS.length
                  ? "cursor-not-allowed bg-slate-800 text-slate-600"
                  : "bg-cyan-500 text-slate-950 hover:bg-cyan-400"
              }`}
            >
              CONTINUE →
            </button>
          </div>
        </div>
      </Shell>
    );
  }

  /* -------------------------- STEP 3: COGNITIVE ------------------------ */
  if (step === "cognitive") {
    const inputCls =
      "w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 outline-none transition focus:border-cyan-500";
    return (
      <Shell step={3} title={STEP_TITLES.cognitive}>
        <div className="mx-auto max-w-2xl">
          <p className="text-sm leading-relaxed text-slate-300">
            A short, self-administered memory and orientation check. Your results are shown to you here but are{" "}
            <strong className="text-amber-300">NOT scored</strong> into your grade or symptom index — display-only.
          </p>
          <div className="mt-5 space-y-4">
            {/* Orientation */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              <p className="text-sm font-semibold text-slate-200">Orientation</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="text-xs text-slate-500">Year</span>
                  <input type="text" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} placeholder="e.g. 2026" className={inputCls} />
                </label>
                <label className="block">
                  <span className="text-xs text-slate-500">Month</span>
                  <select value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls}>
                    <option value="">—</option>
                    {MONTHS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs text-slate-500">Day of week</span>
                  <select value={weekday} onChange={(e) => setWeekday(e.target.value)} className={inputCls}>
                    <option value="">—</option>
                    {WEEKDAYS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            {/* Immediate recall — ITEM 9: study phase shows the list, the recall
                phase removes it from the DOM entirely and reveals the score
                only when the user submits. */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4" data-testid="immediate-recall">
              <p className="text-sm font-semibold text-slate-200">Immediate recall</p>
              {recallPhase === "study" ? (
                <>
                  <p className="mt-1 text-xs text-slate-500">
                    Study this list. It is hidden as soon as you start recall, so memorise it first.
                  </p>
                  <p data-testid="word-list" className="mt-2 font-mono text-sm font-bold text-cyan-300">
                    {WORD_LIST.join(" · ")}
                  </p>
                  <button
                    type="button"
                    data-testid="start-recall"
                    onClick={() => setRecallPhase("recall")}
                    className="mt-3 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-cyan-400"
                  >
                    I&apos;ve studied — hide the list and start recall
                  </button>
                </>
              ) : (
                <>
                  <p className="mt-1 text-xs text-slate-500">
                    Without looking back, type as many words as you can remember. Your score is revealed only when you
                    press submit.
                  </p>
                  <textarea
                    value={recall}
                    onChange={(e) => setRecall(e.target.value)}
                    rows={2}
                    aria-label="Words you remember (immediate recall)"
                    placeholder="Type the words you remember, separated by spaces…"
                    className={`mt-2 ${inputCls}`}
                    data-testid="recall-input"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      data-testid="submit-immediate"
                      onClick={() => setImmediateScore(recallScore(recall))}
                      className="rounded-lg border border-cyan-500/40 px-3.5 py-2 text-xs font-bold text-cyan-300 transition hover:border-cyan-400 hover:text-cyan-200"
                    >
                      Submit immediate recall
                    </button>
                    {immediateScore !== null ? (
                      <span data-testid="immediate-score" className="font-mono text-sm font-bold text-slate-100">
                        Score: {immediateScore}/5
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">Not scored yet — nothing is scored until you submit.</span>
                    )}
                  </div>
                </>
              )}
            </div>
            {/* Digits backward */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              <p className="text-sm font-semibold text-slate-200">Digits backward</p>
              <p className="mt-1 text-xs text-slate-500">Type each sequence backwards (e.g. “2 9 4” → “4 9 2”).</p>
              <div className="mt-3 space-y-3">
                {DIGIT_SEQUENCES.map((seq, i) => (
                  <div key={seq} className="flex items-center gap-3">
                    <span className="w-32 shrink-0 font-mono text-sm font-bold text-slate-200">
                      {seq.split("-").join("  ")}
                    </span>
                    <input
                      type="text"
                      value={digits[i] ?? ""}
                      onChange={(e) => setDigits((d) => d.map((v, j) => (j === i ? e.target.value : v)))}
                      placeholder="reversed…"
                      className={inputCls}
                      aria-label={`Sequence ${i + 1} reversed`}
                    />
                  </div>
                ))}
              </div>
            </div>
            {/* Delayed recall — ITEM 9: also only available once the list is
                hidden, and scored only on submit. */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4" data-testid="delayed-recall">
              <p className="text-sm font-semibold text-slate-200">Delayed recall</p>
              {recallPhase === "study" ? (
                <p className="mt-1 text-xs text-slate-500">
                  Start the recall phase above first — the word list must be hidden before this is attempted.
                </p>
              ) : (
                <>
                  <p className="mt-1 text-xs text-slate-500">
                    Without looking back, type the words from the list earlier. Your score is revealed only when you
                    press submit.
                  </p>
                  <textarea
                    value={delayed}
                    onChange={(e) => setDelayed(e.target.value)}
                    rows={2}
                    aria-label="Words you remember (delayed recall)"
                    placeholder="Type the words you remember, separated by spaces…"
                    className={`mt-2 ${inputCls}`}
                    data-testid="delayed-input"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      data-testid="submit-delayed"
                      onClick={() => setDelayedScore(recallScore(delayed))}
                      className="rounded-lg border border-cyan-500/40 px-3.5 py-2 text-xs font-bold text-cyan-300 transition hover:border-cyan-400 hover:text-cyan-200"
                    >
                      Submit delayed recall
                    </button>
                    {delayedScore !== null ? (
                      <span data-testid="delayed-score" className="font-mono text-sm font-bold text-slate-100">
                        Score: {delayedScore}/5
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">Not scored yet — nothing is scored until you submit.</span>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
          {/* Cognitive battery scores — display-only; recall scores pending until submit */}
          <div className="mt-5 space-y-3">
            <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
              Cognitive battery scores (shown to you only — not scored into your result)
            </p>
            <ScoreBar label="Orientation" score={orientationScore} max={3} />
            <ScoreBar label="Immediate recall" score={immediateScore ?? 0} max={5} pending={immediateScore === null} />
            <ScoreBar label="Digits backward" score={digitsScoreTotal} max={4} />
            <ScoreBar label="Delayed recall" score={delayedScore ?? 0} max={5} pending={delayedScore === null} />
            <p className="text-right font-mono text-sm font-bold text-slate-200">
              Total: {cognitiveComplete ? cognitiveTotal : "—"} / 17
            </p>
          </div>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => setStep("symptoms")}
              className="rounded-lg border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-300 transition hover:border-slate-500"
            >
              ← Back
            </button>
            <button
              type="button"
              onClick={() => setStep("eye")}
              className="flex-1 rounded-lg bg-cyan-500 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-cyan-400"
            >
              CONTINUE →
            </button>
          </div>
        </div>
      </Shell>
    );
  }

  /* ----------------------------- STEP 4: EYE --------------------------- */
  if (step === "eye") {
    const optionCls = (active: boolean, isBad: boolean) =>
      `flex-1 rounded-xl border p-3.5 text-center text-sm font-semibold transition ${
        active
          ? isBad
            ? "border-amber-500/60 bg-amber-500/10 text-amber-200"
            : "border-cyan-500/60 bg-cyan-500/10 text-cyan-200"
          : "border-slate-700 bg-slate-900/50 text-slate-400 hover:border-slate-500 hover:text-slate-200"
      }`;
    return (
      <Shell step={4} title={STEP_TITLES.eye}>
        <div className="mx-auto max-w-2xl">
          <Chip tone="cyan">Optional</Chip>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            These observations are experimental and not diagnostic. You can skip any or all of them.
          </p>
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs leading-relaxed text-slate-500">
            Shine a light briefly toward the eyes to observe pupil reaction. Ask the person to follow a slowly moving
            finger for smooth pursuit. This is a rough visual check only. Camera is not used in this self-screen — these
            are observations you make yourself, and nothing here is scored into your result.
          </div>
          <fieldset className="mt-5">
            <legend className="text-sm font-semibold text-slate-200">Pupil light reaction</legend>
            <div className="mt-2.5 flex flex-col gap-2.5 sm:flex-row">
              {(["Normal", "Asymmetric"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  aria-pressed={pupils === o}
                  onClick={() => setPupils(o)}
                  className={optionCls(pupils === o, o === "Asymmetric")}
                >
                  {o}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={pupils === "skipped"}
                onClick={() => setPupils("skipped")}
                className={optionCls(pupils === "skipped", false)}
              >
                Skip
              </button>
            </div>
          </fieldset>
          <fieldset className="mt-5">
            <legend className="text-sm font-semibold text-slate-200">Smooth pursuit</legend>
            <div className="mt-2.5 flex flex-col gap-2.5 sm:flex-row">
              {(["Smooth", "Jerky"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  aria-pressed={pursuit === o}
                  onClick={() => setPursuit(o)}
                  className={optionCls(pursuit === o, o === "Jerky")}
                >
                  {o}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={pursuit === "skipped"}
                onClick={() => setPursuit("skipped")}
                className={optionCls(pursuit === "skipped", false)}
              >
                Skip
              </button>
            </div>
          </fieldset>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            Note: Head stability and precise gaze tracking are rough observations only. This is not a diagnostic
            measurement.
          </p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => setStep("cognitive")}
              className="rounded-lg border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-300 transition hover:border-slate-500"
            >
              ← Back
            </button>
            <button
              type="button"
              onClick={() => setStep("results")}
              className="flex-1 rounded-lg bg-cyan-500 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-cyan-400"
            >
              SEE MY RESULTS →
            </button>
          </div>
        </div>
      </Shell>
    );
  }

  /* ----------------------------- STEP 5: RESULTS ----------------------- */
  const grade = result?.grade;
  const tone = grade ? GRADE_TONE[grade.grade] : GRADE_TONE[1];
  const indexTone =
    (result?.composite ?? 0) >= 67 ? "bg-red-500" : (result?.composite ?? 0) >= 34 ? "bg-amber-500" : "bg-emerald-500";
  const elevated = SYMPTOM_ITEMS.filter((i) => (symptoms[i.key] ?? 0) >= 3);
  // ITEM 7 — zero symptoms render the engine's outcomeLabel / outcomeDetail,
  // never a "Grade 1 · Mild" headline. ITEM 6 — the next-step bullets come from
  // the graded result via nextStepsFor(), so they differ per grade.
  const noSymptomsOutcome = result?.outcome === "no-symptoms-reported";
  const emergencyOutcome = result?.outcome === "emergency-override";
  const nextSteps = nextStepsFor(result);
  return (
    <Shell step={5} title={STEP_TITLES.results}>
      <div className="mx-auto max-w-3xl">
        {/* Seek-care advisory — driven by the engine's seekCare.advised flag
            (true for Grade 2/3 and for overrides), not re-derived from red flags. */}
        {result?.seekCare.advised && (
          <div className="mb-5 rounded-2xl border-2 border-red-500/60 bg-red-950/40 p-5" data-testid="seek-care">
            <p className="text-sm font-bold uppercase tracking-widest text-red-300">
              {result.seekCare.items.length > 0
                ? "⚠ Seek-care advisory — red-flag symptom present"
                : `⚠ Seek care advised — ${result.outcomeLabel}`}
            </p>
            {result.seekCare.items.length > 0 && (
              <ul className="mt-2 space-y-1.5 text-sm text-red-100">
                {result.seekCare.items.map((i) => (
                  <li key={i.key} className="flex items-start gap-2">
                    <span className="mt-0.5 text-red-400">●</span>
                    <span>{i.label}</span>
                  </li>
                ))}
              </ul>
            )}
            {result.seekCare.reason && (
              <p className="mt-2 text-xs text-red-200/80">Why: {result.seekCare.reason}.</p>
            )}
            <p className="mt-3 text-xs text-red-200/80">
              If this is an emergency, call 911 immediately. Do not rely on this self-screen.
            </p>
          </div>
        )}
        {/* Outcome / grade estimate. ITEM 7: a no-symptoms result never shows a
            grade headline — it shows the engine's outcomeLabel + outcomeDetail. */}
        <div className={`rounded-2xl border-2 p-6 ${noSymptomsOutcome ? "border-emerald-500/40 bg-emerald-500/5" : tone.card}`} data-testid="outcome-card">
          <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
            {noSymptomsOutcome ? "Screening outcome" : "Screening estimate"}
          </p>
          {noSymptomsOutcome ? (
            <div className="mt-2">
              <p className="text-3xl font-extrabold text-emerald-300" data-testid="outcome-label">
                {result?.outcomeLabel}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate-300" data-testid="outcome-detail">
                {result?.outcomeDetail ??
                  "Keep monitoring: re-check if any symptom appears, and seek care right away if it worsens."}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                No symptoms reported on the checklist — there is no grade to show. This is not a diagnosis or a
                clearance.
              </p>
            </div>
          ) : (
            <div className="mt-2 flex items-center gap-4">
              <p className={`text-5xl font-extrabold ${tone.text}`}>Grade {grade?.grade ?? "—"}</p>
              <div>
                <p className={`text-lg font-bold ${tone.text}`}>
                  {grade ? GRADE_SCHEME.find((g) => g.grade === grade.grade)?.title.split(" · ")[1] : ""}
                </p>
                <p className="text-xs text-slate-400">
                  Based on your 22 symptom ratings. Not a diagnosis — see guidance below.
                </p>
                {emergencyOutcome && (
                  <p className="mt-1 text-xs font-semibold text-red-200" data-testid="informational-only">
                    Emergency override active — the grade is informational only, not a diagnosis.
                  </p>
                )}
              </div>
            </div>
          )}
          {/* Symptom index (supporting detail) */}
          <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-200">Symptom index</p>
              <p className="font-mono text-sm font-bold text-slate-100">
                {result?.composite ?? 0}
                <span className="text-xs font-normal text-slate-500">/100</span>
              </p>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-800">
              <div className={`h-full ${indexTone} rounded-full transition-all duration-500`} style={{ width: `${result?.composite ?? 0}%` }} />
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Average of your 22 symptom ratings, mapped to a unified 0–100 scale by the {BRAND} engine.
            </p>
          </div>
          {/* Elevated symptoms */}
          <div className="mt-4">
            <p className="text-xs font-bold uppercase tracking-widest text-slate-500">Elevated symptoms (rated 3 or higher)</p>
            {elevated.length === 0 ? (
              <p className="mt-2 text-sm text-slate-400">No symptoms rated 3 or higher.</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {elevated.map((i) => (
                  <Chip key={i.key} tone="amber">
                    {i.label} {symptoms[i.key]}/6
                  </Chip>
                ))}
              </div>
            )}
          </div>
        </div>
        {/* ITEM 6 — grade-specific next steps, chosen from the graded result. */}
        <div className="mt-4 rounded-2xl border-2 border-cyan-500/30 bg-cyan-500/5 p-5" data-testid="next-steps">
          <p className="text-xs font-bold uppercase tracking-widest text-cyan-300/90">
            {noSymptomsOutcome ? "Recommended next steps — no symptoms reported" : `Recommended next steps — ${result?.outcomeLabel ?? "Grade 1"}`}
          </p>
          <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-slate-200">
            {nextSteps.map((g) => (
              <li key={g} className="flex items-start gap-2">
                <span className="mt-1 text-cyan-400">→</span>
                <span>{g}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-400">
            Screening guidance only — not a diagnosis, and not a return-to-play decision.
          </p>
        </div>
        {/* Cognitive recap (display-only) */}
        <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-slate-200">Cognitive battery</p>
            <Chip tone="slate">not scored — display-only</Chip>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-sm text-slate-300">
            <span>Orientation {orientationScore}/3</span>
            <span>Immediate recall {immediateScore === null ? "—" : `${immediateScore}/5`}</span>
            <span>Digits backward {digitsScoreTotal}/4</span>
            <span>Delayed recall {delayedScore === null ? "—" : `${delayedScore}/5`}</span>
            <span>Total {cognitiveComplete ? cognitiveTotal : "—"}/17</span>
          </div>
        </div>
        {/* Eye recap (display-only) */}
        <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-slate-200">Eye &amp; gaze</p>
            <Chip tone="slate">optional · not scored</Chip>
          </div>
          <p className="mt-2 text-sm text-slate-400">
            {pupils === "skipped" && pursuit === "skipped"
              ? "Eye assessment was skipped."
              : `Pupil light reaction: ${pupils} · Smooth pursuit: ${pursuit}. Camera was not used in this self-screen.`}
          </p>
        </div>
        {/* Self-screening disclaimers — carried on every result (guardrails) */}
        <div className="mt-4 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-5">
          <p className="text-xs font-bold uppercase tracking-widest text-amber-300/90">
            Self-screening notice · not a diagnosis
          </p>
          <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-slate-300">
            {SELF_SCREENING_GUIDANCE.map((g) => (
              <li key={g} className="flex items-start gap-2">
                <span className="mt-1 text-amber-400">→</span>
                <span>{g}</span>
              </li>
            ))}
          </ul>
        </div>
        {/* Explicit-send (device-local by default; user-initiated only) */}
        <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-200">Share your results</p>
            <Chip tone="emerald">device-local by default</Chip>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            Your results stay on this device. Nothing is transmitted unless you choose to send them.
          </p>
          {sendState === "idle" && (
            <button
              type="button"
              onClick={() => setSendState("consent")}
              className="mt-3 rounded-lg border border-cyan-500/40 px-4 py-2.5 text-sm font-semibold text-cyan-300 transition hover:border-cyan-400 hover:text-cyan-200"
            >
              Send my results to {BRAND}
            </button>
          )}
          {sendState === "consent" && (
            <div className="mt-3 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4">
              <p className="text-xs leading-relaxed text-slate-300">{SEND_CONSENT}</p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setSendState("idle")}
                  className="rounded-lg border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:border-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void sendResults()}
                  className="rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-cyan-400"
                >
                  Yes, send my results
                </button>
              </div>
            </div>
          )}
          {sendState === "sending" && <p className="mt-3 text-sm text-slate-400">Sending…</p>}
          {sendState === "sent" && sendResponse && (
            <div className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4 text-xs leading-relaxed text-emerald-100">
              <p className="font-bold text-emerald-300">Sent — server confirmed:</p>
              <p className="mt-1 font-mono">
                {sendResponse.outcome === "no-symptoms-reported"
                  ? String(sendResponse.outcomeLabel)
                  : `grade ${String(sendResponse.grade)} (${String(sendResponse.gradeLabel)})`}
                {" · "}symptom index {String(sendResponse.composite)}/100 · seek care advised:{" "}
                {String(sendResponse.seekCareAdvised)}
              </p>
              <p className="mt-2 text-emerald-200/70">
                What was transmitted: your 22 symptom ratings and your red-flag answers. Nothing else — no name, no
                email, no camera data.
              </p>
            </div>
          )}
          {sendState === "error" && (
            <div className="mt-3 rounded-xl border border-red-500/40 bg-red-950/30 p-4 text-xs text-red-100">
              <p className="font-bold">Send failed — nothing was transmitted.</p>
              <p className="mt-1">{sendError}</p>
            </div>
          )}
        </div>
        {/* Actions */}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={resetAll}
            className="rounded-lg border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-300 transition hover:border-slate-500"
          >
            ← Start a new self-screen
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-300 transition hover:border-slate-500"
          >
            Print / save report
          </button>
        </div>
        <p className="disclaimer mt-4 text-center">
          Generated by {BRAND} Self-screen — not a medical device. Not a diagnosis.
        </p>
      </div>
    </Shell>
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
  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950/90">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <a href="/" className="flex items-center gap-2" aria-label={`${BRAND} home`}>
            <BrandMark className="h-8 w-8" />
            <BrandWordmark className="text-lg" />
            <span className="rounded-full border border-slate-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Self-screen
            </span>
          </a>
          <a href="/" className="text-sm text-slate-400 transition hover:text-cyan-300">
            ← landing
          </a>
        </div>
        {/* Persistent top banner (NCP A.8 verbatim) */}
        <div className="border-t border-red-500/20 bg-red-950/40 px-4 py-2 text-center text-xs font-semibold text-red-200">
          ⚠ {SCREEN_TOP_BANNER}
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        {showSteps && (
          <div className="mb-5 flex flex-wrap items-center gap-x-2 gap-y-2 sm:gap-x-3">
            {STEP_LABELS.map((s, i) => (
              <div key={s.n} className="flex shrink-0 items-center gap-2 sm:gap-3">
                <StepBadge n={s.n} active={i + 1 === step} done={i + 1 < step} />
                <span className={`text-[11px] font-semibold sm:text-xs ${i + 1 === step ? "text-slate-100" : "text-slate-600"}`}>
                  {s.label}
                </span>
                {i < STEP_LABELS.length - 1 && <span className="hidden h-px w-3 bg-slate-700 sm:block sm:w-4" />}
              </div>
            ))}
          </div>
        )}
        <h1 className="mb-4 text-xl font-bold text-slate-100">{title}</h1>
        {children}
      </main>
      <SiteFooter />
      <footer className="border-t border-slate-800 bg-slate-950">
        <div className="mx-auto max-w-4xl px-4 py-6">
          <p className="text-sm font-bold uppercase tracking-widest text-slate-300">Self-screening notice</p>
          <ul className="disclaimer mt-2 space-y-1">
            {TERMS_LINES.map((l) => (
              <li key={l}>· {l}</li>
            ))}
          </ul>
          <details className="mt-3 rounded-lg border border-slate-800 bg-slate-900/40 p-3">
            <summary className="cursor-pointer text-sm font-semibold text-slate-300">Terms · privacy — read before sending</summary>
            <p className="disclaimer mt-2">{PRIVACY_STATEMENT}</p>
          </details>
          <p className="disclaimer mt-4">
            {BRAND} Self-screen · For self-screening only · Not a medical device · Not a diagnosis
          </p>
        </div>
      </footer>
    </div>
  );
}