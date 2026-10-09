/**
 * OcuCognitive Engine — Optical Assessment Module
 * ===============================================
 *
 * Pure, deterministic, documented module for the OcuCognitive Engine decision-support
 * pipeline:
 *
 *   1. EMERGENCY-TRIAGE CHECK   — checked FIRST, overrides everything.
 *   2. OPTICAL METRICS          — four oculomotor heuristics (webcam or manual),
 *                                 each an ESTIMATE on a 0–100 scale.
 *   3. INJURY-GRADE ESTIMATE    — weighted composite → Grade 1 / 2 / 3.
 *   4. NEXT-STEP PROTOCOL       — tied to the grade; the triage override wins.
 *
 * No side effects, no framework imports, fully unit-testable.
 *
 * ------------------------------------------------------------------------------
 * POSITIONING / GUARDRAILS (carried on every results surface by the UI)
 * ------------------------------------------------------------------------------
 * - This module produces ESTIMATES for DECISION SUPPORT by licensed athletic
 *   trainers and team physicians. It is NOT a diagnosis, NOT clearance to play,
 *   and NOT prescriptive medical direction.
 * - The emergency-triage criteria are factual red flags, not estimates. When any
 *   is present they ALWAYS override the grade and protocol below.
 * - All optical values are heuristics (proxy measurements), not calibrated
 *   clinical measurements; they must be validated before any clinical claim.
 * - Frames captured by the webcam mode never leave the device.
 */

/* ------------------------------------------------------------------ */
/* Metric model                                                        */
/* ------------------------------------------------------------------ */

export type OpticalMetricName = "pupillary" | "saccade" | "pursuit" | "convergence";

export type Confidence = "low" | "medium" | "high";

export interface OpticalMetric {
  name: OpticalMetricName;
  /** Human-readable label, e.g. "Pupillary response heuristic". */
  label: string;
  /**
   * Abnormality score 0–100.
   *   0  = within expected range for an uninjured adult
   *   100 = maximal deviation from expected
   * Every value is an ESTIMATE derived from on-device optical heuristics.
   */
  value: number;
  confidence: Confidence;
  /** One-line plain-language explanation of what was measured. */
  note: string;
}

export const METRIC_META: Record<
  OpticalMetricName,
  { key: string; label: string; what: string }
> = {
  pupillary: {
    key: "PUP",
    label: "Pupillary response heuristic",
    what: "Pupil-region constriction and light reactivity, estimated from on-screen brightness pulses.",
  },
  saccade: {
    key: "SAC",
    label: "Saccade / latency proxy",
    what: "Gaze-shift timing and accuracy when a target rapidly changes position.",
  },
  pursuit: {
    key: "PUR",
    label: "Smooth-pursuit tracking",
    what: "Tracking error while following a slow, smoothly moving target.",
  },
  convergence: {
    key: "CON",
    label: "Convergence heuristic",
    what: "Inward eye alignment when a target moves to near distance.",
  },
};

/* ------------------------------------------------------------------ */
/* Emergency triage (STEP A — checked FIRST, overrides everything)     */
/* ------------------------------------------------------------------ */

export interface EmergencyFindings {
  /** Loss of consciousness > 1 minute */
  locOver1Min: boolean;
  /** Glasgow Coma Scale < 13 */
  gcsUnder13: boolean;
  /** Worsening double vision */
  worseningDiplopia: boolean;
  /** Severe cervical (neck) tenderness */
  severeCervicalTenderness: boolean;
}

export const EMERGENCY_CRITERIA: ReadonlyArray<{
  key: keyof EmergencyFindings;
  label: string;
}> = [
  { key: "locOver1Min", label: "Loss of consciousness > 1 minute" },
  { key: "gcsUnder13", label: "Glasgow Coma Scale < 13 (if GCS assessed)" },
  { key: "worseningDiplopia", label: "Worsening double vision" },
  { key: "severeCervicalTenderness", label: "Severe cervical (neck) tenderness" },
];

/** Returns the labels of every triage criterion that is present. */
export function emergencyCriteriaTriggered(f: EmergencyFindings): string[] {
  return EMERGENCY_CRITERIA.filter((c) => f[c.key]).map((c) => c.label);
}

/* ------------------------------------------------------------------ */
/* Grading weights + thresholds (documented)                           */
/* ------------------------------------------------------------------ */

/**
 * Composite weighting — each metric's share of the 0–100 grade score.
 * Rationale: pupillary response is the most specific optical reflex for acute
 * disturbance, so it leads; saccade and pursuit are complementary oculomotor
 * tracking loads; convergence is the least robust of the four webcam proxies,
 * so it carries the smallest weight. Missing metrics drop out and remaining
 * weights are re-normalized to 100%.
 */
export const METRIC_WEIGHTS: Record<OpticalMetricName, number> = {
  pupillary: 0.3,
  saccade: 0.25,
  pursuit: 0.25,
  convergence: 0.2,
};

/** Engine version — the API reports this verbatim so clients can track which
 * engine definition they are consuming. Bump when the grading config changes.
 *
 * v2.0-pending-validation = the Option 3 merged engine: NeuroCheck Pro's
 * 22-item symptom checklist now feeds the same 0–100 combined index alongside
 * the optical metrics (see mergedEngine.ts). The v1 optical-only behavior is
 * unchanged and remains the fallback for metrics-only requests (bit-identical). */
export const ENGINE_VERSION = "v2.0-pending-validation";

/* ------------------------------------------------------------------ */
/* Grade bands — THE single source of truth for the cut-offs           */
/* ------------------------------------------------------------------ */

export interface GradeBand {
  grade: InjuryGrade;
  label: GradeLabel;
  /** Display title, e.g. "Grade 2 · Moderate". */
  title: string;
  /** Lowest composite score in the band, inclusive. */
  minComposite: number;
  /** Highest composite score in the band, inclusive. */
  maxComposite: number;
  /** Display range, e.g. "composite 34–67". */
  range: string;
}

function bandRange(min: number, max: number): string {
  if (min <= 0) return `composite ≤ ${max}`;
  if (max >= 100) return `composite ≥ ${min}`;
  return `composite ${min}–${max}`;
}

/**
 * THE grade bands. Every surface derives from this ONE array: the engine's grade
 * assignment (bandGradeForComposite below, used by computeGrade and the merged
 * engine), the human-readable GRADE_SCHEME ranges, the GET /api/engine config,
 * and the home page's published cut-offs (src/routes/index.tsx imports it via
 * mergedEngine.ts). Change a number here and every surface follows — no surface
 * may hardcode a cut-off (bug-list item 12).
 *
 * Cut-offs:
 *   Grade 1 — composite ≤ 33   all-Slight symptom profile (every item rated
 *                             2 → 33) stays Grade 1.
 *   Grade 2 — composite 34–67  all-Moderate (every item rated 4 → 67) lands in
 *                             Grade 2. The band was widened by one point (it was
 *                             34–66) because the 0–6 symptom scale maps
 *                             "Moderate" to exactly 67, which used to sit ON the
 *                             Grade 3 boundary and sent an all-Moderate profile
 *                             straight to the emergency protocol (item 13).
 *   Grade 3 — composite ≥ 68   all-Severe (items rated 5–6 → 83–100) stays
 *                             Grade 3.
 */
export const GRADE_BANDS: ReadonlyArray<GradeBand> = [
  {
    grade: 1,
    label: "mild",
    title: "Grade 1 · Mild",
    minComposite: 0,
    maxComposite: 33,
    range: bandRange(0, 33),
  },
  {
    grade: 2,
    label: "moderate",
    title: "Grade 2 · Moderate",
    minComposite: 34,
    maxComposite: 67,
    range: bandRange(34, 67),
  },
  {
    grade: 3,
    label: "severe",
    title: "Grade 3 · Severe",
    minComposite: 68,
    maxComposite: 100,
    range: bandRange(68, 100),
  },
];

/** Score below this → Grade 1 (mild) — derived from GRADE_BANDS (34). */
export const GRADE_1_MAX_SCORE = GRADE_BANDS[1].minComposite;
/** Score at/above this → Grade 3 (severe) — derived from GRADE_BANDS (68). */
export const GRADE_2_MAX_SCORE = GRADE_BANDS[2].minComposite;

/**
 * Machine-readable band endpoints DERIVED from GRADE_BANDS (exposed for the
 * API / docs):
 *   Grade 1 ⇔ composite ≤ GRADE_1_MAX_COMPOSITE (33)
 *   Grade 2 ⇔ GRADE_1_MAX_SCORE .. GRADE_2_LAST_COMPOSITE (34–67)
 *   Grade 3 ⇔ composite ≥ GRADE_2_MAX_SCORE (68)
 */
export const GRADE_1_MAX_COMPOSITE = GRADE_BANDS[0].maxComposite;
export const GRADE_2_LAST_COMPOSITE = GRADE_BANDS[1].maxComposite;

/** The band a 0–100 composite score falls in (score clamped + rounded). */
export function bandGradeForComposite(score: number): GradeBand {
  const s = Math.min(100, Math.max(0, Math.round(score)));
  return (
    GRADE_BANDS.find((b) => s >= b.minComposite && s <= b.maxComposite) ??
    GRADE_BANDS[GRADE_BANDS.length - 1]
  );
}

/** The band for a grade number. */
export function bandForGrade(grade: InjuryGrade): GradeBand {
  return GRADE_BANDS.find((b) => b.grade === grade) ?? GRADE_BANDS[0];
}

/**
 * Re-label a grade result at a FORCED (higher) grade — the composite score and
 * the per-metric evidence are preserved verbatim so the override stays fully
 * transparent (the API explains it in `overrides`).
 */
export function withGrade(result: GradeResult, grade: InjuryGrade): GradeResult {
  if (grade === result.grade) return result;
  const band = bandForGrade(grade);
  return { ...result, grade: band.grade, label: band.label, title: band.title, protocol: PROTOCOLS[grade] };
}
/**
 * Single-metric safety bump: if ANY metric reaches 80+, the grade is raised to
 * at least Grade 2 even when the composite is low (a single strong optical
 * deviation is treated as more informative than the average).
 */
export const SINGLE_METRIC_MIN_GRADE_2 = 80;
/** A single metric at 93+ forces at least Grade 3 (severe). */
export const SINGLE_METRIC_MIN_GRADE_3 = 93;

export type InjuryGrade = 1 | 2 | 3;
export type GradeLabel = "mild" | "moderate" | "severe";

/**
 * Human-readable grade scheme — a straight projection of GRADE_BANDS (the one
 * source of the cut-offs above), so the ranges shown on ANY surface match the
 * numbers the engine actually grades on.
 */
export const GRADE_SCHEME: ReadonlyArray<{
  grade: InjuryGrade;
  label: GradeLabel;
  title: string;
  range: string;
}> = GRADE_BANDS.map((b) => ({
  grade: b.grade,
  label: b.label,
  title: b.title,
  range: b.range,
}));

/* ------------------------------------------------------------------ */
/* Protocols (tied to grade)                                           */
/* ------------------------------------------------------------------ */

export type ProtocolId = "sideline-continuation" | "removal-serial" | "emergency-referral";

export interface Protocol {
  id: ProtocolId;
  title: string;
  summary: string;
  /** Decision-support steps — for licensed staff to apply with their own judgment. */
  steps: string[];
}

export const PROTOCOLS: Record<InjuryGrade, Protocol> = {
  1: {
    id: "sideline-continuation",
    title: "Sideline continuation with monitoring",
    summary:
      "Low optical deviation. Continued activity is a licensed-staff decision only; this estimate does not clear anyone to play.",
    steps: [
      "Record this optical estimate and the incident details in the sideline report.",
      "If activity continues, it does so under sustained observation by licensed staff — this estimate is NOT clearance.",
      "Repeat the optical assessment after roughly 15 minutes and compare metrics.",
      "At ANY point: worsening symptoms/signs, a new emergency criterion, or rising optical metrics moves the athlete to the removal or escalation path.",
    ],
  },
  2: {
    id: "removal-serial",
    title: "Removal from activity + serial assessment",
    summary:
      "Moderate optical deviation. Remove for the session and monitor serially; same-day return is not supported by this estimate.",
    steps: [
      "Remove from activity for the remainder of the session.",
      "Begin serial assessment: re-run this optical estimate at ~15–30 minute intervals and track symptoms/signs; document each pass.",
      "Do not base a same-day return on this estimate; return-to-participation decisions rest with the licensed medical professional and standard protocol.",
      "If any metric worsens during serial checks, or any emergency criterion appears, escalate to emergency evaluation.",
    ],
  },
  3: {
    id: "emergency-referral",
    title: "Emergency evaluation recommended",
    summary:
      "High optical deviation. Escalate promptly — do not delay evaluation.",
    steps: [
      "Recommend prompt evaluation by emergency/medical services — do not delay.",
      "Keep the athlete under continuous observation while awaiting evaluation; do not leave them unattended.",
      "Monitor for any change in level of consciousness, breathing, or vision.",
      "Transport and evaluation decisions rest with the licensed medical professional at the scene.",
    ],
  },
};

export const EMERGENCY_OVERRIDE_PROTOCOL: Protocol = {
  id: "emergency-referral",
  title: "EMERGENCY TRIAGE REQUIRED — escalate to emergency evaluation now",
  summary:
    "One or more emergency-triage criteria are present. This finding overrides any injury-grade estimate from the optical assessment, regardless of the optical metrics.",
  steps: [
    "Escalate to emergency evaluation NOW — do not delay based on optical metrics.",
    "Keep the athlete under continuous observation while awaiting evaluation; do not leave them unattended.",
    "Monitor level of consciousness, breathing, and any change in vision.",
    "Document the triage criteria met and this override in the incident record.",
    "Transport and evaluation decisions rest with the licensed medical professional at the scene.",
  ],
};

/**
 * Hard ocular-sign override (bug-list item 3): unequal or absent pupils is an
 * emergency-level sign in this engine. It is NOT one of the four emergency-triage
 * criteria (that list is unchanged and still takes priority) — it is a separate
 * hard override evaluated right after triage and before the normal grade result,
 * because averaging a maximal pupil finding into a weighted composite can land on
 * Grade 1 (one abnormal pupil item among four metrics ≈ 18/100).
 *
 * Same protocol id as the emergency path ("emergency-referral"), so every
 * existing protocol renderer keeps working; the title/summary name the rule.
 */
export const PUPIL_OVERRIDE_PROTOCOL: Protocol = {
  id: "emergency-referral",
  title: "EMERGENCY ESCALATION — pupils unequal or absent",
  summary:
    "Unequal or absent pupils is a hard emergency sign. It forces the emergency pathway and overrides any injury-grade estimate — do not continue testing.",
  steps: [
    "Escalate to emergency evaluation NOW — do not continue the assessment based on optical or symptom scores.",
    "Do not leave the athlete unattended; keep them under continuous observation while awaiting evaluation.",
    "Monitor level of consciousness, breathing, and any change in vision or pupil response.",
    "Document the pupil finding (unequal / absent) and this hard override in the incident record.",
    "Transport and evaluation decisions rest with the licensed medical professional at the scene.",
  ],
};

/* ------------------------------------------------------------------ */
/* Disclaimers (carried verbatim on every API/UI results surface)      */
/* ------------------------------------------------------------------ */

export const DISCLAIMERS = {
  headline: "Decision support · not a diagnosis.",
  intendedUsers: "For licensed athletic trainers and team physicians.",
  body:
    "The SafeNoggin engine produces optical estimates for licensed athletic trainers and team physicians. It does not diagnose concussion, clear anyone to play, or direct medical care.",
  heuristicsWarning:
    "All optical values are uncalibrated heuristics (proxy measurements) on a 0–100 abnormality scale and must be validated before any clinical claim.",
  emergencyOverride:
    "Emergency-triage criteria always override the injury-grade estimate and protocol, and the athlete's condition can change — reassess whenever symptoms evolve.",
  notClearance:
    "This tool supplements — never replaces — your evaluation, judgment, and institution's concussion protocol.",
} as const;

/* ------------------------------------------------------------------ */
/* Assessment                                                          */
/* ------------------------------------------------------------------ */

export interface GradeResult {
  grade: InjuryGrade;
  label: GradeLabel;
  title: string;
  /** Composite abnormality score 0–100 (weighted, re-normalized). */
  score: number;
  /** Per-metric contribution to the composite: weight × value (0–100 scale). */
  contributions: { metric: OpticalMetricName; weight: number; value: number; contribution: number }[];
  /** Metrics sorted by contribution, most influential first — transparency. */
  drivers: OpticalMetric[];
  protocol: Protocol;
}

export interface AssessmentResult {
  emergency: { triggered: boolean; criteria: string[] };
  grade: GradeResult | null; // null when triage is triggered (override)
  /** Mirror of the input metrics (for display). */
  metrics: OpticalMetric[];
}

/** Pure grade computation from optical metrics (assumes triage already cleared). */
export function computeGrade(metrics: OpticalMetric[]): GradeResult {
  const present = metrics.filter((m) => Number.isFinite(m.value));
  if (present.length === 0) {
    throw new Error("At least one optical metric is required to compute a grade estimate.");
  }
  const totalWeight = present.reduce((s, m) => s + METRIC_WEIGHTS[m.name], 0);
  const contributions = present
    .map((m) => {
      const weight = METRIC_WEIGHTS[m.name] / totalWeight; // re-normalize
      const value = Math.min(100, Math.max(0, m.value));
      return { metric: m.name, weight, value, contribution: weight * value };
    })
    .sort((a, b) => b.contribution - a.contribution);

  let score = contributions.reduce((s, c) => s + c.contribution, 0);
  score = Math.round(Math.min(100, Math.max(0, score)));

  // Grade assignment — band from GRADE_BANDS (the one source of the cut-offs),
  // then the documented single-metric safety bumps on top:
  //   composite ≥ GRADE_2_MAX_SCORE (68)   → Grade 3
  //   composite ≥ GRADE_1_MAX_SCORE (34)   → Grade 2
  //   any single metric ≥ 93               → Grade 3
  //   any single metric ≥ 80               → at least Grade 2
  const worst = Math.max(...present.map((m) => m.value));
  let grade: InjuryGrade = bandGradeForComposite(score).grade;
  if (worst >= SINGLE_METRIC_MIN_GRADE_3) grade = 3;
  else if (worst >= SINGLE_METRIC_MIN_GRADE_2 && grade < 2) grade = 2;

  const scheme = bandForGrade(grade);
  const drivers = present.slice().sort((a, b) => {
    const ca = contributions.find((c) => c.metric === a.name)?.contribution ?? 0;
    const cb = contributions.find((c) => c.metric === b.name)?.contribution ?? 0;
    return cb - ca;
  });

  return {
    grade,
    label: scheme.label,
    title: scheme.title,
    score,
    contributions,
    drivers,
    protocol: PROTOCOLS[grade],
  };
}

/**
 * The single-metric safety bumps that apply to a set of optical metrics (the
 * engine's two documented escalators). Reported so every surface can explain a
 * grade that the composite alone would not produce (bug-list item 14).
 */
export interface SingleMetricEscalation {
  rule: "single-metric-escalator" | "single-metric-severe-escalator";
  metric: OpticalMetricName;
  label: string;
  value: number;
  minGrade: InjuryGrade;
  reason: string;
}

export function singleMetricEscalations(metrics: OpticalMetric[]): SingleMetricEscalation[] {
  const out: SingleMetricEscalation[] = [];
  for (const m of metrics) {
    if (!Number.isFinite(m.value)) continue;
    if (m.value >= SINGLE_METRIC_MIN_GRADE_3) {
      out.push({
        rule: "single-metric-severe-escalator",
        metric: m.name,
        label: METRIC_META[m.name].label,
        value: Math.min(100, Math.max(0, m.value)),
        minGrade: 3,
        reason: `${METRIC_META[m.name].label} is at ${Math.min(100, Math.max(0, m.value))}/100, at or above the single-metric escalator ${SINGLE_METRIC_MIN_GRADE_3} — the grade is raised to at least Grade 3.`,
      });
    } else if (m.value >= SINGLE_METRIC_MIN_GRADE_2) {
      out.push({
        rule: "single-metric-escalator",
        metric: m.name,
        label: METRIC_META[m.name].label,
        value: Math.min(100, Math.max(0, m.value)),
        minGrade: 2,
        reason: `${METRIC_META[m.name].label} is at ${Math.min(100, Math.max(0, m.value))}/100, at or above the single-metric escalator ${SINGLE_METRIC_MIN_GRADE_2} — the grade is raised to at least Grade 2.`,
      });
    }
  }
  return out;
}

/**
 * Run the full pipeline: triage first, then grading. When triage is triggered
 * the grade is still computed for the record but the result carries the override
 * (the UI must show the emergency protocol and treat the grade as non-binding).
 */
export function runAssessment(input: {
  emergency: EmergencyFindings;
  metrics: OpticalMetric[];
}): AssessmentResult {
  const criteria = emergencyCriteriaTriggered(input.emergency);
  const triggered = criteria.length > 0;
  const grade = computeGrade(input.metrics);
  return {
    emergency: { triggered, criteria },
    grade, // kept for documentation; UI applies the override when triggered
    metrics: input.metrics,
  };
}

/* ------------------------------------------------------------------ */
/* Manual fallback mapping (documented)                                */
/* ------------------------------------------------------------------ */

/**
 * The manual self-report's 0–3 severity scale tops out at a maximal-deviation
 * "Absent or unequal" pupil option — a hard emergency sign (see
 * manualInputsToMetrics below and mergedEngine's pupil override).
 */
export const MANUAL_PUPIL_ABSENT_OR_UNEQUAL = 3;

/**
 * Structured self-report inputs, each on a 0–3 severity scale:
 *   0 = absent / within normal, 1 = slight, 2 = moderate, 3 = severe.
 * Mapped to the SAME 0–100 metric scale used by the webcam heuristics so the
 * grading pipeline is identical for both sources.
 */
export interface ManualInputs {
  /** Perceived light sensitivity / photophobia (0–3). */
  photophobia: number;
  /** Perceived pupil response: 0 normal, 1 sluggish, 2 slow/dilated, 3 absent or unequal. */
  pupilPerception: number;
  /** Difficulty shifting gaze quickly between targets (0–3). */
  saccadeDifficulty: number;
  /** Symptoms triggered by rapid gaze shifts (0–3). */
  saccadeTolerance: number;
  /** Difficulty tracking a smoothly moving target (0–3). */
  pursuitDifficulty: number;
  /** Difficulty keeping near targets single/converging (0–3). */
  convergenceDifficulty: number;
  /** Double vision at near distance (0–3). */
  doubleVisionNear: number;
}

/**
 * Documented mapping (self-report → same 0–100 abnormality scale):
 *   pupillary   = 100 × (0.6·pupilPerception + 0.4·photophobia) / 3
 *                 — EXCEPT pupilPerception = 3 ("Absent or unequal"), which is a
 *                 maximal-deviation sign and maps to the top of the scale (100)
 *                 so a hard pupil finding can never be averaged down into
 *                 "Grade 1 · Mild" (bug-list item 3). 100 also trips the
 *                 single-metric severe escalator (≥ 93) → Grade 3 +
 *                 emergency-referral protocol on every surface.
 *   saccade     = 100 × (0.6·saccadeDifficulty + 0.4·saccadeTolerance) / 3
 *   pursuit     = 100 × pursuitDifficulty / 3
 *   convergence = 100 × (0.6·convergenceDifficulty + 0.4·doubleVisionNear) / 3
 */
export function manualInputsToMetrics(i: ManualInputs): OpticalMetric[] {
  const scale = (v: number) => Math.min(3, Math.max(0, v));
  const p = scale(i.pupilPerception);
  const ph = scale(i.photophobia);
  const sd = scale(i.saccadeDifficulty);
  const st = scale(i.saccadeTolerance);
  const pu = scale(i.pursuitDifficulty);
  const cv = scale(i.convergenceDifficulty);
  const dv = scale(i.doubleVisionNear);
  return [
    {
      name: "pupillary",
      label: METRIC_META.pupillary.label,
      value: p >= MANUAL_PUPIL_ABSENT_OR_UNEQUAL
        ? 100
        : Math.round((100 * (0.6 * p + 0.4 * ph)) / 3),
      confidence: "low",
      note:
        p >= MANUAL_PUPIL_ABSENT_OR_UNEQUAL
          ? "Self-report: pupils absent or unequal — maximal-deviation hard sign (emergency escalation)."
          : "Self-report: perceived pupil response and light sensitivity.",
    },
    {
      name: "saccade",
      label: METRIC_META.saccade.label,
      value: Math.round((100 * (0.6 * sd + 0.4 * st)) / 3),
      confidence: "low",
      note: "Self-report: difficulty with and symptoms from rapid gaze shifts.",
    },
    {
      name: "pursuit",
      label: METRIC_META.pursuit.label,
      value: Math.round((100 * pu) / 3),
      confidence: "low",
      note: "Self-report: difficulty tracking a moving target.",
    },
    {
      name: "convergence",
      label: METRIC_META.convergence.label,
      value: Math.round((100 * (0.6 * cv + 0.4 * dv)) / 3),
      confidence: "low",
      note: "Self-report: convergence difficulty and near double vision.",
    },
  ];
}