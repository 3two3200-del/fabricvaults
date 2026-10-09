import { useState } from "react";
import { manualInputsToMetrics, type ManualInputs, type OpticalMetric } from "~/lib/concussion";
import { Chip } from "~/components/ui";

interface Props {
  /**
   * Fired with the mapped optical metrics AND the raw 0–3 self-report answers,
   * so the /assess flow can derive the engine's hard-override findings
   * (unequal/absent pupils, Severe visual findings) from the same answers.
   * The second argument is optional for callers that only need the metrics.
   */
  onComplete: (metrics: OpticalMetric[], inputs: ManualInputs) => void;
  /** Reset trigger when switching back to webcam mode. */
  resetKey?: string;
}

/** 0–3 structured self-report scale, mapped by the engine to the same 0–100 metric scale. */
const FIELDS: ReadonlyArray<{
  key: keyof ManualInputs;
  label: string;
  prompt: string;
  options: string[];
}> = [
  {
    key: "photophobia",
    label: "Light sensitivity",
    prompt: "How sensitive do the eyes feel to light right now?",
    options: ["Normal", "Slight", "Moderate", "Severe"],
  },
  {
    key: "pupilPerception",
    label: "Pupil response",
    prompt: "Perceived pupil response to light (or unequal pupils noticed by staff):",
    options: ["Normal", "Sluggish", "Slow / dilated", "Absent or unequal"],
  },
  {
    key: "saccadeDifficulty",
    label: "Quick gaze shifts",
    prompt: "How hard is it to shift gaze quickly between two points (e.g. corner to corner)?",
    options: ["Normal", "Slight", "Moderate", "Severe"],
  },
  {
    key: "saccadeTolerance",
    label: "Symptoms on gaze shifts",
    prompt: "Do rapid gaze shifts trigger discomfort, dizziness, or blurred/double vision?",
    options: ["None", "Mild", "Moderate", "Severe"],
  },
  {
    key: "pursuitDifficulty",
    label: "Tracking a moving target",
    prompt: "How hard is it to smoothly follow a slow-moving target (e.g. a finger or pen) with the eyes?",
    options: ["Normal", "Slight", "Moderate", "Severe"],
  },
  {
    key: "convergenceDifficulty",
    label: "Near convergence",
    prompt: "How hard is it to keep both eyes converged as a target moves toward the nose?",
    options: ["Normal", "Slight", "Moderate", "Severe"],
  },
  {
    key: "doubleVisionNear",
    label: "Double vision at near",
    prompt: "Is there any double vision at near distance?",
    options: ["None", "Slight", "Moderate", "Severe"],
  },
];

/**
 * ITEM 4 — the questionnaire starts with NO selection (every answer is
 * undefined, so no radio is pre-checked and "Normal" is never assumed) and
 * every question must be answered before the result can be submitted. This
 * mirrors the /screen symptom checklist behaviour.
 */
export function ManualOpticalForm({ onComplete, resetKey }: Props) {
  const [vals, setVals] = useState<Partial<ManualInputs>>({});
  const [blocked, setBlocked] = useState(false);

  const missing = FIELDS.filter((f) => typeof vals[f.key] !== "number");
  const answered = FIELDS.length - missing.length;
  const complete = missing.length === 0;

  const submit = () => {
    if (!complete) {
      setBlocked(true);
      return;
    }
    const inputs = vals as ManualInputs;
    onComplete(manualInputsToMetrics(inputs), inputs);
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5" data-reset-key={resetKey}>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm font-bold uppercase tracking-widest text-cyan-300/80">Manual self-report fallback</p>
        <Chip tone="amber">low-signal estimates</Chip>
      </div>
      <p className="mb-5 text-xs leading-relaxed text-slate-400">
        Webcam unavailable? Answer these structured questions instead — the engine maps them to the same four optical
        metric scales (pupillary, saccade, pursuit, convergence) so the grading pipeline is identical. Answer for the
        <strong> current</strong> state, right after the suspected impact. Nothing is preselected — every question must
        be answered before the estimate is produced.
      </p>

      <div className="space-y-5">
        {FIELDS.map((f) => (
          <fieldset key={f.key} data-question={f.key} data-answered={typeof vals[f.key] === "number"}>
            <legend className="text-sm font-semibold text-slate-200">
              {f.label}
              {typeof vals[f.key] !== "number" && (
                <span className="ml-2 rounded-full border border-amber-500/40 px-2 py-0.5 align-middle text-[10px] font-semibold text-amber-300">
                  required
                </span>
              )}
            </legend>
            <p className="mt-0.5 text-xs text-slate-500">{f.prompt}</p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {f.options.map((opt, i) => {
                const selected = vals[f.key] === i;
                return (
                  <label
                    key={opt}
                    className={`flex cursor-pointer items-center justify-center rounded-lg border px-2 py-2 text-center text-xs font-medium transition ${
                      selected
                        ? "border-cyan-500/60 bg-cyan-500/10 text-cyan-200"
                        : "border-slate-700 bg-slate-900/50 text-slate-400 hover:border-slate-500"
                    }`}
                  >
                    <input
                      type="radio"
                      name={f.key}
                      className="sr-only"
                      checked={selected}
                      onChange={() => setVals((v) => ({ ...v, [f.key]: i }))}
                    />
                    {opt}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>

      <p className="mt-5 text-center text-xs font-semibold text-slate-400" aria-live="polite">
        {answered} of {FIELDS.length} answered —{" "}
        {complete ? "ready to submit" : "every question must be answered to continue"}
      </p>

      {!complete && (
        <p
          className={`mt-2 rounded-lg border p-3 text-xs leading-relaxed ${
            blocked
              ? "border-red-500/50 bg-red-950/30 text-red-100"
              : "border-amber-500/30 bg-amber-500/5 text-amber-200"
          }`}
        >
          {blocked && <strong>Cannot submit yet — some questions are unanswered. </strong>}
          Missing answers: {missing.map((f) => f.label).join(", ")}.
        </p>
      )}

      <button
        type="button"
        disabled={!complete}
        aria-disabled={!complete}
        onClick={submit}
        className={`mt-4 w-full rounded-lg px-5 py-3 text-sm font-bold transition ${
          complete
            ? "bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            : "cursor-not-allowed bg-slate-800 text-slate-600"
        }`}
      >
        {complete ? "USE THESE SELF-REPORTS" : "ANSWER EVERY QUESTION TO CONTINUE"}
      </button>
      <p className="mt-3 border-t border-slate-800 pt-3 text-[11px] leading-relaxed text-slate-500">
        Self-reports are estimates, not measurements. The emergency triage check in the previous step still takes precedence over
        anything entered here. A "Severe" visual answer or an unequal/absent pupil answer is a hard finding and cannot
        come back as a mild grade.
      </p>
    </div>
  );
}
