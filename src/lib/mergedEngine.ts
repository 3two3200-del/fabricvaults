/**
 * OcuCognitive Engine — Merged Assessment Module (Option 3 · Phase 1)
 * ===================================================================
 *
 * The unified engine module for the Option 3 merge. It adds NeuroCheck Pro's
 * 22-item SCAT-5-derived symptom checklist (each rated 0–6) to OcuCon's
 * existing optical engine (src/lib/concussion.ts) so BOTH evidence blocks feed
 * ONE 0–100 combined index and ONE grade scheme (Grade 1/2/3, unchanged bands).
 *
 * Owner-ratified phase-1 rules (engine + API only — no consumer UI in phase 1):
 *
 *   1. Scale mapping — each symptom answer maps to 0–100 via value/6*100 rounded
 *      (0→0, 1→17, 2→33, 3→50, 4→67, 5→83, 6→100). The symptom index is the
 *      MEAN of the answered items (unanswered excluded; none answered ⇒ the
 *      symptom block is absent). Merged combined index =
 *      0.40 × symptomIndex + 0.60 × opticalComposite when BOTH blocks are
 *      present.
 *   2. Fallbacks — metrics-only ⇒ combined = optical composite EXACTLY as the
 *      v1 engine computed it (bit-identical, no regression); symptoms-only ⇒
 *      combined = symptom index alone (grade still computed on the same 0–100
 *      bands, noted symptom-only basis).
 *   3. Severity language — Grade 1/2/3 on every surface; grade bands
 *      (≤33 / 34–67 / ≥68, see GRADE_BANDS in concussion.ts) and the
 *      single-metric escalators (≥80 → at least Grade 2, ≥93 → Grade 3 on
 *      optical metrics) live in concussion.ts.
 *   4. Triage — the professional emergency-tri criteria (EMERGENCY_CRITERIA
 *      from concussion.ts) are checked FIRST and always override the grade and
 *      protocol (unchanged behavior). NeuroCheck Pro's 6 consumer red flags are
 *      ADVISORY ONLY: they set seekCareAdvised + the flagged items and NEVER
 *      override the grade or protocol (the consumer surface uses them to render
 *      a "seek care" prompt).
 *   5. Hard overrides (bug-list item 3) — evaluated AFTER triage and BEFORE the
 *      operative grade result, so a serious sign can never come back as
 *      "Grade 1 · Mild / sideline continuation":
 *        · pupils unequal or absent           → emergency pathway + Grade 3
 *        · any Severe visual finding          → Grade 2 minimum + no same-day RTP
 *      Both are reported in `overrides` with the triggering finding (item 14).
 *   6. Zero symptoms reported with no other finding is its own outcome
 *      ("No symptoms reported" + monitoring advice), never Grade 1 · Mild
 *      (bug-list item 7). seekCareAdvised tracks the grade/overrides, not only
 *      the consumer red flags (item 6).
 *
 * Grade cut-offs come from GRADE_BANDS in concussion.ts — the single source,
 * re-exported here for the API, the docs and the home page (item 12).
 *
 * No side effects, no framework imports, fully unit-testable. Every grading
 * constant is imported from concussion.ts — this module never re-implements the
 * optical grading (computeGrade / runAssessment are reused verbatim for the
 * optical-only path so v1 behavior is provably preserved).
 */

import {
  EMERGENCY_OVERRIDE_PROTOCOL,
  GRADE_1_MAX_SCORE,
  GRADE_2_MAX_SCORE,
  GRADE_BANDS,
  GRADE_SCHEME,
  MANUAL_PUPIL_ABSENT_OR_UNEQUAL,
  PROTOCOLS,
  PUPIL_OVERRIDE_PROTOCOL,
  SINGLE_METRIC_MIN_GRADE_2,
  SINGLE_METRIC_MIN_GRADE_3,
  bandGradeForComposite,
  computeGrade,
  emergencyCriteriaTriggered,
  singleMetricEscalations,
  withGrade,
  type EmergencyFindings,
  type GradeResult,
  type InjuryGrade,
  type ManualInputs,
  type OpticalMetric,
  type Protocol,
} from "./concussion";

/**
 * Re-export the grade cut-offs so any surface (and the API config) can import
 * the authoritative band numbers from ONE place — the merged engine module
 * (bug-list item 12). Never hardcode a cut-off: derive the display from
 * GRADE_BANDS.
 */
export { GRADE_BANDS, GRADE_1_MAX_SCORE, GRADE_2_MAX_SCORE };

/* ------------------------------------------------------------------ */
/* Symptom checklist — NeuroCheck Pro Section A.2 (exact, verbatim)    */
/* ------------------------------------------------------------------ */

/** Prompt and legend carried from the NeuroCheck Pro symptom screen. */
export const SYMPTOM_PROMPT =
  "Rate each symptom from 0 (none) to 6 (severe) based on how you feel right now.";

export const SYMPTOM_SCALE = {
  min: 0,
  max: 6,
  legend: "None 0 / Mild 1–2 / Moderate 3–4 / Severe 5–6",
} as const;

/**
 * The exact 22-item SCAT-5-derived checklist as shipped in NeuroCheck Pro.
 * Keys are stable identifiers (the NCP bundle's own keys); labels are the
 * verbatim on-screen labels. Every item is rated on the 0–6 scale.
 */
export const SYMPTOM_ITEMS = [
  { key: "headache", label: "Headache" },
  { key: "pressure", label: "Pressure in head" },
  { key: "neckPain", label: "Neck pain" },
  { key: "nausea", label: "Nausea or vomiting" },
  { key: "dizziness", label: "Dizziness" },
  { key: "blurredVision", label: "Blurred vision" },
  { key: "balance", label: "Balance problems" },
  { key: "lightSensitivity", label: "Sensitivity to light" },
  { key: "noiseSensitivity", label: "Sensitivity to noise" },
  { key: "slowedDown", label: "Feeling slowed down" },
  { key: "inAFog", label: "Feeling in a fog" },
  { key: "dontFeelRight", label: "Don't feel right" },
  { key: "concentrating", label: "Difficulty concentrating" },
  { key: "remembering", label: "Difficulty remembering" },
  { key: "fatigue", label: "Fatigue" },
  { key: "confusion", label: "Confusion" },
  { key: "drowsiness", label: "Drowsiness" },
  { key: "fallingAsleep", label: "Trouble falling asleep" },
  { key: "emotional", label: "More emotional" },
  { key: "irritability", label: "Irritability" },
  { key: "sadness", label: "Sadness" },
  { key: "nervous", label: "Nervous or anxious" },
] as const;

export type SymptomKey = (typeof SYMPTOM_ITEMS)[number]["key"];

/** Partial answers are allowed: unanswered items are excluded from the mean. */
export type SymptomScores = Partial<Record<SymptomKey, number>>;

/** 0–6 rating → 0–100 abnormality scale:  value/6*100, rounded (0,17,33,50,67,83,100). */
export function symptomValueTo100(value: number): number {
  return Math.round((value / SYMPTOM_SCALE.max) * 100);
}

/**
 * Symptom index = mean of ANSWERED items on the 0–100 mapping (unanswered
 * excluded). Returns null when no items are answered (the symptom block is
 * then absent and contributes nothing). Rounded to one decimal for reporting;
 * the blended composite uses this same rounded value for transparency.
 */
export function symptomIndex(scores: SymptomScores): number | null {
  const answered = SYMPTOM_ITEMS.filter((item) => {
    const v = scores[item.key];
    return typeof v === "number" && Number.isFinite(v);
  });
  if (answered.length === 0) return null;
  const mean =
    answered.reduce((sum, item) => sum + symptomValueTo100(scores[item.key] as number), 0) /
    answered.length;
  return Math.round(mean * 10) / 10;
}

/* ------------------------------------------------------------------ */
/* Hard-override findings (bug-list item 3)                            */
/* ------------------------------------------------------------------ */

/**
 * On the 0–6 checklist legend (see SYMPTOM_SCALE) a rating of 5 or 6 is
 * "Severe". A Severe rating on a VISUAL item is a hard finding: the grade can
 * never come back Grade 1 on it, and same-day return to play is not supported.
 */
export const SEVERE_SYMPTOM_MIN = 5;

/**
 * Symptom-checklist items treated as VISUAL for the severe-visual override
 * ("diplopia or other visual item rated Severe" — bug-list item 3). These are
 * the two visual items in the SCAT-derived 22-item checklist.
 */
export const VISUAL_SYMPTOM_KEYS = ["blurredVision", "lightSensitivity"] as const;
export type VisualSymptomKey = (typeof VISUAL_SYMPTOM_KEYS)[number];

/**
 * Visual findings that live OUTSIDE the symptom checklist — the manual
 * self-report's visual items (each rated 0–3, where 3 = "Severe"; see
 * ManualInputs in concussion.ts). A caller reports them in the request's
 * `findings.severeVisualFindings` block when they were rated Severe, because a
 * 0–100 metric score cannot carry the discrete severity (a severe near-double-
 * vision answer alone averages down to ≈8/100 → Grade 1 without the override).
 */
export const SEVERE_VISUAL_FINDINGS = [
  { key: "doubleVisionNear", label: "Near double vision (reported Severe)" },
  { key: "convergenceDifficulty", label: "Convergence difficulty (reported Severe)" },
  { key: "pursuitDifficulty", label: "Difficulty tracking a moving target (reported Severe)" },
  { key: "photophobia", label: "Light sensitivity / photophobia (reported Severe)" },
] as const satisfies ReadonlyArray<{ key: keyof ManualInputs; label: string }>;

export type SevereVisualFindingKey = (typeof SEVERE_VISUAL_FINDINGS)[number]["key"];

/**
 * Discrete clinical/self-reported signs the numeric 0–100 metric scales cannot
 * express. Evaluated as HARD OVERRIDES after the emergency-triage criteria and
 * before the normal grade result (bug-list item 3). Additive input: omitting it
 * leaves every previous behaviour intact.
 */
export interface ClinicalFindings {
  /**
   * Pupils unequal or absent — an emergency-level sign. Forces the emergency
   * pathway (do not continue testing) and a minimum Grade 3.
   */
  pupilsUnequalOrAbsent?: boolean;
  /**
   * Visual findings rated Severe that are not symptom-checklist items (see
   * SEVERE_VISUAL_FINDINGS). Enforces minimum Grade 2 + no same-day return.
   */
  severeVisualFindings?: SevereVisualFindingKey[];
}

/** Map the manual self-report's 0–3 answers to the hard-override findings. */
export function manualHardSigns(inputs: ManualInputs): ClinicalFindings {
  return {
    pupilsUnequalOrAbsent: inputs.pupilPerception >= MANUAL_PUPIL_ABSENT_OR_UNEQUAL,
    severeVisualFindings: SEVERE_VISUAL_FINDINGS.filter((f) => inputs[f.key] >= 3).map(
      (f) => f.key,
    ),
  };
}

/** The visual findings present in a set of symptom answers, with their ratings. */
export function severeVisualSymptomFindings(
  scores: SymptomScores | undefined,
): { key: VisualSymptomKey; label: string; value: number }[] {
  if (!scores) return [];
  return VISUAL_SYMPTOM_KEYS.flatMap((key) => {
    const value = scores[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < SEVERE_SYMPTOM_MIN) {
      return [];
    }
    const item = SYMPTOM_ITEMS.find((s) => s.key === key)!;
    return [{ key, label: item.label, value }];
  });
}

/** Labels for the reported severe visual findings (unknown keys are echoed). */
export function severeVisualFindingLabels(keys: readonly string[] | undefined): string[] {
  if (!keys || keys.length === 0) return [];
  return keys.map((key) => SEVERE_VISUAL_FINDINGS.find((f) => f.key === key)?.label ?? `${key} (reported Severe)`);
}

/* ------------------------------------------------------------------ */
/* Consumer red flags — NeuroCheck Pro Section A.3 (exact, verbatim)   */
/* ------------------------------------------------------------------ */

/**
 * NeuroCheck Pro's 6 consumer red flags. ADVISORY ONLY in the merged engine:
 * they never override the grade or protocol (unlike EMERGENCY_CRITERIA) —
 * they surface seekCareAdvised + the flagged items so the consumer face can
 * render a "seek care" prompt. `noneOfAbove` is NCP UI state, not an engine
 * flag, so it is deliberately not part of this schema.
 */
export const CONSUMER_RED_FLAGS = [
  { key: "lossOfConsciousness", label: "Loss of consciousness (even brief)" },
  { key: "repeatedVomiting", label: "Repeated vomiting or worsening headache" },
  { key: "seizure", label: "Seizure or convulsions" },
  { key: "oneSideWeakness", label: "Slurred speech, weakness, or numbness on one side" },
  { key: "increasingConfusion", label: "Increasing confusion or agitation" },
  { key: "clearFluid", label: "Clear fluid from nose or ears" },
] as const;

export type ConsumerRedFlagKey = (typeof CONSUMER_RED_FLAGS)[number]["key"];
export type ConsumerRedFlagAnswers = Partial<Record<ConsumerRedFlagKey, boolean>>;

export interface ConsumerRedFlagTriggered {
  key: ConsumerRedFlagKey;
  label: string;
}

/** The consumer red flags that are set (true), as {key, label} pairs. */
export function consumerRedFlagsTriggered(
  answers: ConsumerRedFlagAnswers,
): ConsumerRedFlagTriggered[] {
  return CONSUMER_RED_FLAGS.filter((f) => answers[f.key] === true).map((f) => ({
    key: f.key,
    label: f.label,
  }));
}

/* ------------------------------------------------------------------ */
/* Blend (owner-ratified 40/60)                                        */
/* ------------------------------------------------------------------ */

/** Merge weights for the combined index when BOTH evidence blocks are present. */
export const BLEND_WEIGHTS = {
  symptoms: 0.4,
  optical: 0.6,
} as const;

/** combined = 0.40·symptomIndex + 0.60·opticalComposite, rounded to an integer. */
export function blendComposite(symptomIdx: number, opticalComposite: number): number {
  return Math.round(BLEND_WEIGHTS.symptoms * symptomIdx + BLEND_WEIGHTS.optical * opticalComposite);
}

/**
 * Grade assignment on a 0–100 score with the OPTICAL single-metric escalators
 * applied when optical metrics are available (owner decision: the escalators
 * remain optical-metric rules). Band logic is byte-for-byte the same as
 * computeGrade() in concussion.ts:
 *   score ≥ 68 OR worstMetric ≥ 93            → Grade 3
 *   score ≥ 34 OR worstMetric ≥ 80            → Grade 2
 *   else                                      → Grade 1
 */
export function gradeFromCompositeScore(score: number, worstMetricValue?: number): GradeResult {
  const s = Math.min(100, Math.max(0, Math.round(score)));
  let grade: InjuryGrade = bandGradeForComposite(s).grade;
  if ((worstMetricValue ?? 0) >= SINGLE_METRIC_MIN_GRADE_3) grade = 3;
  else if ((worstMetricValue ?? 0) >= SINGLE_METRIC_MIN_GRADE_2 && grade < 2) grade = 2;
  const scheme = GRADE_SCHEME.find((g) => g.grade === grade)!;
  return {
    grade,
    label: scheme.label,
    title: scheme.title,
    score: s,
    contributions: [],
    drivers: [],
    protocol: PROTOCOLS[grade],
  };
}

/* ------------------------------------------------------------------ */
/* Hard overrides — evaluated after triage, before the normal result   */
/* (bug-list items 3 + 14)                                             */
/* ------------------------------------------------------------------ */

export type OverrideRule =
  | "emergency-triage"
  | "pupil-abnormality"
  | "severe-visual-finding"
  | "single-metric-escalator"
  | "single-metric-severe-escalator";

/**
 * Structured explanation of ONE rule that changed the operative result. Every
 * override carries the finding that triggered it, where the finding came from,
 * and what the rule did — so a forced grade is never unexplained (bug-list
 * item 14).
 */
export interface AppliedOverride {
  rule: OverrideRule;
  /** The finding that triggered the rule, in human-readable terms. */
  finding: string;
  /** Where the finding came from. */
  source: "emergency-triage" | "optical-metric" | "symptom-checklist" | "reported-sign";
  /** What the rule does to the result. */
  effect: "emergency-pathway" | "minimum-grade";
  /** Minimum grade the rule enforces (present when effect === "minimum-grade"). */
  minGrade?: InjuryGrade;
  /** True when the rule means no same-day return to play is supported. */
  noSameDayReturnPlay: boolean;
  /** One sentence naming the rule and the finding. */
  reason: string;
}

/** Which mechanism produced the operative protocol. */
export type ProtocolBasis =
  | "grade"
  | "emergency-triage-override"
  | "pupil-abnormality-override";

/** Machine-readable outcome marker for the UI (bug-list item 7). */
export type AssessmentOutcome = "graded" | "emergency-override" | "no-symptoms-reported";

/** Monitoring advice shown with the "No symptoms reported" outcome (item 7). */
export const NO_SYMPTOMS_ADVICE =
  "No symptoms were reported on the checklist. Keep monitoring: re-check if any symptom appears or worsens (headache, dizziness, nausea, vision changes, feeling slowed or foggy), and escalate if any emergency-triage criterion appears. This screen is not clearance to play.";

export const NO_SYMPTOMS_LABEL = "No symptoms reported";

export const EMERGENCY_OUTCOME_LABEL = "Emergency escalation required";

/* ------------------------------------------------------------------ */
/* Merged assessment pipeline                                          */
/* ------------------------------------------------------------------ */

export type Basis = "optical" | "symptom" | "blended";

export interface MergedAssessmentInput {
  /** Professional emergency-triage criteria — checked first, always override. */
  emergency: EmergencyFindings;
  /** Consumer red flags — advisory only (seekCareAdvised; never override). */
  consumerRedFlags?: ConsumerRedFlagAnswers;
  /** Optical metrics (webcam or manual fallback). May be empty for symptoms-only. */
  metrics: OpticalMetric[];
  /** Symptom ratings 0–6 per item. May be absent for metrics-only. */
  symptoms?: SymptomScores;
  /**
   * Discrete hard-override signs the metric scales cannot carry (unequal/absent
   * pupils, severe visual findings outside the checklist). Additive — omitting
   * it preserves the previous behaviour exactly.
   */
  findings?: ClinicalFindings;
}

export interface MergedAssessmentResult {
  /** Professional triage state (overrides grade/protocol when triggered). */
  emergency: { triggered: boolean; criteria: string[] };
  /** Advisory consumer red-flag state (never overrides). */
  seekCare: { advised: boolean; reason: string | null; items: ConsumerRedFlagTriggered[] };
  /** Which evidence block(s) produced the combined index. */
  basis: Basis;
  /** Operative grade estimate (after hard overrides; informational when triage fired). */
  grade: GradeResult;
  /** Every override rule that fired, highest priority first. */
  overrides: AppliedOverride[];
  /** The highest-priority applied override, or null when no rule fired. */
  primaryOverride: AppliedOverride | null;
  /** True when the symptoms block was submitted and every answered item was 0. */
  noSymptoms: boolean;
  /** True when no same-day return to play is supported by this result. */
  noSameDayReturnPlay: boolean;
  /** Which mechanism produced the operative protocol. */
  protocolBasis: ProtocolBasis;
  /** Operative protocol (triage > pupil override > grade). */
  protocol: Protocol;
  /** Machine-readable outcome marker for the UI. */
  outcome: AssessmentOutcome;
  /** Human-readable outcome label (e.g. "No symptoms reported"). */
  outcomeLabel: string;
  /** Extra detail for the outcome — the monitoring advice for no-symptoms. */
  outcomeDetail: string | null;
  /** The combined 0–100 index (the API's `composite` field). */
  composite: number;
  /** Optical sub-score (present when metrics were supplied). */
  opticalComposite: number | null;
  /** Symptom sub-index (present when at least one symptom was answered). */
  symptomIndex: number | null;
  /** Full optical grade result when metrics were supplied (per-metric detail). */
  opticalGrade: GradeResult | null;
  /** Mirror of the input metrics (for display). */
  metrics: OpticalMetric[];
}

/**
 * Run the merged pipeline:
 *   STEP A — professional emergency-triage check FIRST (always overrides; unchanged).
 *   STEP B — optical composite via computeGrade() when metrics present,
 *            symptom index when symptoms present.
 *   STEP C — combined index per the owner-ratified 40/60 blend + fallbacks,
 *            grade on the shared GRADE_BANDS (+ optical single-metric escalators
 *            when optical metrics are present).
 *   STEP D — HARD OVERRIDES (bug-list item 3), after triage and before the
 *            operative result: unequal/absent pupils → emergency pathway +
 *            minimum Grade 3; any Severe visual finding → minimum Grade 2 + no
 *            same-day return to play. Both are explained in `overrides`.
 *   STEP E — consumer red flags + the no-symptoms marker are advisory output.
 */
export function runMergedAssessment(input: MergedAssessmentInput): MergedAssessmentResult {
  const criteria = emergencyCriteriaTriggered(input.emergency);
  const triageTriggered = criteria.length > 0;
  const findings = input.findings ?? {};

  const opticalGrade = input.metrics.length > 0 ? computeGrade(input.metrics) : null;
  const symIdx = input.symptoms ? symptomIndex(input.symptoms) : null;

  let basis: Basis;
  let composite: number;
  let grade: GradeResult;

  if (opticalGrade && symIdx !== null) {
    basis = "blended";
    composite = blendComposite(symIdx, opticalGrade.score);
    const worst = Math.max(...input.metrics.map((m) => m.value));
    grade = gradeFromCompositeScore(composite, worst);
  } else if (opticalGrade) {
    // Metrics-only ⇒ bit-identical to the v1 engine (computeGrade verbatim).
    basis = "optical";
    composite = opticalGrade.score;
    grade = opticalGrade;
  } else if (symIdx !== null) {
    basis = "symptom";
    composite = Math.round(symIdx);
    grade = gradeFromCompositeScore(composite);
  } else {
    throw new Error(
      "Merged assessment requires at least one evidence block: optical metrics or symptom scores.",
    );
  }

  /* ---------------------------------------------------------------- */
  /* STEP D — hard overrides (after triage, before the operative grade) */
  /* ---------------------------------------------------------------- */

  const overrides: AppliedOverride[] = [];
  let effectiveGrade = grade.grade;

  // (1) Emergency triage — protocol override (priority over every other rule).
  if (triageTriggered) {
    overrides.push({
      rule: "emergency-triage",
      finding: criteria.join("; "),
      source: "emergency-triage",
      effect: "emergency-pathway",
      noSameDayReturnPlay: true,
      reason: `Emergency-triage criterion present (${criteria.join("; ")}): the emergency pathway replaces the injury-grade estimate and protocol.`,
    });
  }

  // (2) Unequal or absent pupils → emergency pathway + minimum Grade 3.
  const pupilSign = findings.pupilsUnequalOrAbsent === true;
  if (pupilSign) {
    overrides.push({
      rule: "pupil-abnormality",
      finding: "Pupils unequal or absent",
      source: "reported-sign",
      effect: "emergency-pathway",
      minGrade: 3,
      noSameDayReturnPlay: true,
      reason:
        "Rule: pupils unequal or absent ⇒ emergency escalation. A maximal pupil finding must never be averaged down to a mild grade, so the grade is raised to Grade 3 and the emergency pathway applies — do not continue testing.",
    });
    effectiveGrade = 3;
  }

  // (3) Any Severe visual finding → minimum Grade 2 + no same-day return.
  const severeVisualFromSymptoms = severeVisualSymptomFindings(input.symptoms);
  const severeVisualFromReport = severeVisualFindingLabels(findings.severeVisualFindings);
  if (severeVisualFromSymptoms.length > 0 || severeVisualFromReport.length > 0) {
    const parts = [
      ...severeVisualFromSymptoms.map((f) => `${f.label} rated Severe (${f.value}/6)`),
      ...severeVisualFromReport,
    ];
    const raised = effectiveGrade < 2;
    overrides.push({
      rule: "severe-visual-finding",
      finding: parts.join("; "),
      source: severeVisualFromSymptoms.length > 0 ? "symptom-checklist" : "reported-sign",
      effect: "minimum-grade",
      minGrade: 2,
      noSameDayReturnPlay: true,
      reason: `Rule: any Severe visual finding ⇒ at least Grade 2 and no same-day return to play. Finding: ${parts.join("; ")}.${raised ? " The grade was raised to Grade 2." : ""}`,
    });
    if (raised) effectiveGrade = 2;
  }

  // (4) Optical single-metric escalators — reported when they actually raise the
  //     grade above the band the composite alone would give.
  if (opticalGrade) {
    const bandGrade = bandGradeForComposite(composite).grade;
    for (const esc of singleMetricEscalations(input.metrics)) {
      if (esc.minGrade > bandGrade) {
        overrides.push({
          rule: esc.rule,
          finding: `${esc.label} at ${esc.value}/100`,
          source: "optical-metric",
          effect: "minimum-grade",
          minGrade: esc.minGrade,
          noSameDayReturnPlay: esc.minGrade >= 2,
          reason: esc.reason,
        });
      }
    }
  }

  if (effectiveGrade > grade.grade) grade = withGrade(grade, effectiveGrade);

  /* ---------------------------------------------------------------- */
  /* STEP E — protocol, outcome marker, advisory output                */
  /* ---------------------------------------------------------------- */

  const protocolBasis: ProtocolBasis = triageTriggered
    ? "emergency-triage-override"
    : pupilSign
      ? "pupil-abnormality-override"
      : "grade";
  const protocol =
    protocolBasis === "emergency-triage-override"
      ? EMERGENCY_OVERRIDE_PROTOCOL
      : protocolBasis === "pupil-abnormality-override"
        ? PUPIL_OVERRIDE_PROTOCOL
        : PROTOCOLS[grade.grade];

  const emergencyPathway = triageTriggered || pupilSign;
  const symptomsSubmitted = input.symptoms !== undefined && symIdx !== null;
  const noSymptoms = symptomsSubmitted && symIdx === 0;
  const noSameDayReturnPlay = emergencyPathway || grade.grade >= 2;

  const careItems = input.consumerRedFlags
    ? consumerRedFlagsTriggered(input.consumerRedFlags)
    : [];
  // Bug-list item 6: "seek care advised" must track the result, not just the
  // consumer red flags — a high-severity grade or any override advises care.
  const seekCareReasons: string[] = [];
  if (emergencyPathway) seekCareReasons.push("emergency override active");
  if (grade.grade >= 2) seekCareReasons.push(`grade ${grade.grade} (${grade.label}) estimate`);
  if (careItems.length > 0) seekCareReasons.push(`reported red flag(s): ${careItems.map((i) => i.label).join(", ")}`);
  const seekCareAdvised = seekCareReasons.length > 0;

  const outcome: AssessmentOutcome = emergencyPathway
    ? "emergency-override"
    : noSymptoms && grade.grade === 1
      ? "no-symptoms-reported"
      : "graded";
  const outcomeLabel =
    outcome === "emergency-override"
      ? EMERGENCY_OUTCOME_LABEL
      : outcome === "no-symptoms-reported"
        ? NO_SYMPTOMS_LABEL
        : grade.title;

  return {
    emergency: { triggered: triageTriggered, criteria },
    seekCare: {
      advised: seekCareAdvised,
      reason: seekCareReasons.length > 0 ? seekCareReasons.join("; ") : null,
      items: careItems,
    },
    basis,
    grade,
    overrides,
    primaryOverride: overrides.length > 0 ? overrides[0] : null,
    noSymptoms,
    noSameDayReturnPlay,
    protocolBasis,
    protocol,
    outcome,
    outcomeLabel,
    outcomeDetail: outcome === "no-symptoms-reported" ? NO_SYMPTOMS_ADVICE : null,
    composite,
    opticalComposite: opticalGrade ? opticalGrade.score : null,
    symptomIndex: symIdx,
    opticalGrade,
    metrics: input.metrics,
  };
}