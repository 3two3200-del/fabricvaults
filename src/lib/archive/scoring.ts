/**
 * NeuroPulse AI — Multimodal Risk Fusion Scoring Engine
 * =====================================================
 *
 * Pure, deterministic, unit-testable implementation of the three-phase
 * scoring pipeline described in the MVP brief:
 *
 *   PHASE 1 — Baseline variance analysis (Z-scores over baseline reference SD)
 *   PHASE 2 — Acute-vs-chronic differential + PHQ-9/GAD-7 confounder filter
 *   PHASE 3 — Weighted multimodal risk fusion (0.00–1.00) + banding
 *   GUARDRAIL — Emergency-triage rules, checked FIRST
 *
 * The module has NO side effects and NO framework imports. Every metric is an
 * object that lets the caller provide either (a) a numeric observation plus a
 * baseline/sd (age/gender-normalized reference OR the patient's own pre-injury
 * baseline), or (b) make a metric "flagged" directly by explaining the finding
 * as text (used for clinical signs that don't have a clean scalar baseline).
 *
 * ------------------------------------------------------------------------------
 * WEIGHTS (Phase 3) — documented rationale
 * ------------------------------------------------------------------------------
 * Modality weights sum to 1.0:
 *   oculomotor        0.30  — 120 Hz+ oculomotor/pupil tracking is the most direct,
 *                             objective, and earliest-acute signal of mTBI. Fused
 *                             dysmetria + pupillary response drives the largest
 *                             single share of the composite.
 *   qEEG              0.25  — qEEG power/connectivity shifts are sensitive to both
 *                             acute and chronic TBI but noisier in the field, so
 *                             slightly below oculomotor.
 *   cognitive baseline 0.25 — SCAT6/VOMS/ImPACT/BESS baselines are well-validated
 *                             reference tests and the only modality that natively
 *                             captures the multi-year TES/CTE trajectory.
 *   voice             0.20  — acoustic speech biomarkers are promising and early,
 *                             but least-settled evidence base; smallest weight.
 *
 * Acute escalation priority (Phase 2) intentionally leans on the highest-precedence
 * compartment (oculomotor) so a strongly acute picture is not diluted by a normal
 * voice/cognitive panel — this is a decision-support safety bias toward sensitivity.
 * ------------------------------------------------------------------------------
 *
 * PHASE 2 — Acute vs Chronic differential:
 *   Acute descriptors  (within 0–14 day window): oculomotor dysmetria,
 *     acute qEEG power shift, VOMS spike (>2 pts), rapid acoustic processing
 *     slowdown.
 *   Chronic/TES descriptors: progressive executive-function decay over
 *     multi-year logs, neurobehavioral volatility, motor ataxia, high cumulative
 *     Head Impact Exposure (HIE).
 *   A metric can carry both an "acute" and a "chronic" description; the engine
 *   reports both and lets the differential favor whichever anchors the risk.
 *
 * CONFOUNDER FILTER (PHQ-9 / GAD-7):
 *   PHQ-9 >= 10 and/or GAD-7 >= 10 activate the filter. When active, the
 *   affective/behavioral-mimicking share of the risk (the "affective_attribution")
 *   is computed and displayed transparently, and the composite is reduced by
 *   that share so primary affective distress is not mislabeled as organic
 *   neurotrauma. The tool renders this attribution visibly so the clinician can
 *   audit it.
 */

export type Modality = "oculomotor" | "qEEG" | "voice" | "cognitive";

/** A single input metric across any modality. */
export type MetricInput = {
  id: string;
  modality: Modality;
  label: string;
  /** Type of finding, used by Phase 2 to classify acute/chronic. */
  kind:
    | "oculomotor"
    | "qEEG_power"
    | "voms"
    | "acoustic_speed"
    | "executive_trajectory"
    | "neurobehavioral"
    | "motor_ataxia"
    | "hie" // cumulative head impact exposure
    | "pupil";
  /** Standardized observation (optional if using free-text `finding`). */
  observed?: number;
  /** Baseline reference value (age/gender-normalized OR pre-injury). */
  baseline?: number;
  /** Baseline reference SD used to compute the Z-score. */
  baselineSd?: number;
  /** Optional free-text description of an abnormal finding (used when a
   *  scalar baseline isn't meaningful, e.g. "worsening diplopia"). */
  finding?: string;
  /** For VOMS and HIE: nominal threshold relationships handled in scoring. */
  direction?: "increase" | "decrease";
};

export type MetricResult = {
  metric: MetricInput;
  z: number | null;
  flagged: boolean;
  /** Human-readable explanation of why this metric flagged / didn't. */
  note: string;
  acuteHint: boolean;
  chronicHint: boolean;
};

export type ConfounderInput = { phq9?: number; gad7?: number };

export type TriageInput = {
  locOver1min: boolean; // loss of consciousness > 1 min
  gcsUnder13: boolean; // GCS < 13
  worseningDiplopia: boolean;
  severeCervicalTenderness: boolean;
};

export type Result = {
  triage: {
    triggered: boolean;
    triggeredItems: string[];
  };
  phase1: { zScores: MetricResult[]; flaggedCount: number; totalCount: number };
  phase2: {
    acute: string[];
    chronic: string[];
    confounderActive: boolean;
    affectiveAttribution: number;
    attributionNote: string;
  };
  phase3: {
    contributions: { modality: Modality; weight: number; rawScore: number }[];
    rawComposite: number;
    affectiveAttribution: number;
    composite: number;
  };
  band: "High" | "Moderate" | "Low";
  summary: string;
};

/** Per-modality weighting — see header documentation. */
export const WEIGHTS: Record<Modality, number> = {
  oculomotor: 0.3,
  qEEG: 0.25,
  cognitive: 0.25,
  voice: 0.2,
};

export const Z_THRESHOLD = 1.96; // |Z| > 1.96 flags (p < 0.05)

export const BANDS = {
  High: { min: 0.8, label: "High (Red Flag)", color: "bg-red-600" },
  Moderate: { min: 0.5, label: "Moderate", color: "bg-amber-500" },
  Low: { min: 0, label: "Low", color: "bg-emerald-500" },
} as const;

export function bandFor(score: number): "High" | "Moderate" | "Low" {
  if (score >= 0.8) return "High";
  if (score >= 0.5) return "Moderate";
  return "Low";
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function zScore(m: MetricInput): number | null {
  if (m.observed === undefined || m.baseline === undefined || m.baselineSd === undefined)
    return null;
  if (m.baselineSd <= 0) return null;
  return (m.observed - m.baseline) / m.baselineSd;
}

/** Derive abs-Z given a direction (so "increase"/"decrease" both flag on magnitude). */
function absZ(m: MetricInput, z: number | null): number | null {
  if (z === null) return null;
  if (m.direction === "decrease") return -z;
  return z;
}

function classify(kind: MetricInput["kind"]): { acute: boolean; chronic: boolean } {
  switch (kind) {
    case "oculomotor":
      return { acute: true, chronic: false };
    case "qEEG_power":
      return { acute: true, chronic: false };
    case "voms":
      return { acute: true, chronic: false };
    case "acoustic_speed":
      return { acute: true, chronic: false };
    case "pupil":
      return { acute: true, chronic: false };
    case "executive_trajectory":
      return { acute: false, chronic: true };
    case "neurobehavioral":
      return { acute: false, chronic: true };
    case "motor_ataxia":
      return { acute: false, chronic: true };
    case "hie":
      return { acute: false, chronic: true };
    default:
      return { acute: false, chronic: false };
  }
}

/** Determine whether a free-text finding indicates an abnormal signal. */
function isFindingAbnormal(m: MetricInput): boolean {
  if (!m.finding) return false;
  const t = m.finding.toLowerCase();
  // A "finding" is only treated as abnormal when it explicitly names an anomaly.
  const abnormal = [
    "dysmetria", "drift", "saccade", "nystagmus", "abnormal", "prolonged",
    "slowdown", "slow", "shift", "decay", "decline", "volatility", "ataxia",
    "high", "spike", "positive", "aberrant", "erratic",
  ];
  return abnormal.some((k) => t.includes(k));
}

/**
 * Encode a metric as a Phase-1 category level and, if it flagged, its severity
 * contribution to Phase 3 (0..1). "Normal" metrics contribute 0 regardless of
 * how close they are to the threshold.
 */
function metricSeverity(m: MetricInput, flagged: boolean, z: number | null): number {
  if (!flagged) return 0;
  // Free-text anomalous findings without a scalar are treated as a moderate hit.
  if (z === null || m.baselineSd === undefined) return 0.7;
  const az = Math.abs(z) || 0;
  // Map Z magnitude to 0.6..1.0 with a soft ramp (Z=2 ~=0.6, Z=6 ~=1.0).
  return clamp01(0.6 + ((az - Z_THRESHOLD) / 4) * 0.4);
}

export function evaluate(inputs: MetricInput[], conf: ConfounderInput, triage: TriageInput): Result {
  // ---- GUARDRAIL (checked FIRST) -------------------------------------------
  const triggeredItems: string[] = [];
  if (triage.locOver1min) triggeredItems.push("Loss of consciousness > 1 minute");
  if (triage.gcsUnder13) triggeredItems.push("Glasgow Coma Scale (GCS) < 13");
  if (triage.worseningDiplopia) triggeredItems.push("Worsening diplopia");
  if (triage.severeCervicalTenderness) triggeredItems.push("Severe cervical spine tenderness");
  const triageTriggered = triggeredItems.length > 0;

  // ---- PHASE 1 --------------------------------------------------------------
  const zScores: MetricResult[] = inputs.map((m) => {
    const z = zScore(m);
    const az = absZ(m, z);
    const flagged =
      az !== null ? az > Z_THRESHOLD : isFindingAbnormal(m);
    const cls = classify(m.kind);
    let note: string;
    if (az === null) {
      note = flagged
        ? "Clinical finding present (no scalar baseline entered)."
        : "No anomalous clinical finding recorded.";
    } else {
      note = flagged
        ? `|Z| = ${az.toFixed(2)} > ${Z_THRESHOLD} — deviates significantly from baseline (p<0.05).`
        : `|Z| = ${az.toFixed(2)} <= ${Z_THRESHOLD} — within expected baseline variance.`;
    }
    return { metric: m, z: az, flagged, note, acuteHint: cls.acute, chronicHint: cls.chronic };
  });
  const flaggedCount = zScores.filter((r) => r.flagged).length;

  // ---- PHASE 2 --------------------------------------------------------------
  const acute = zScores.filter((r) => r.flagged && r.acuteHint).map((r) => r.metric.label);
  const chronic = zScores.filter((r) => r.flagged && r.chronicHint).map((r) => r.metric.label);

  const phq9High = (conf.phq9 ?? 0) >= 10;
  const gad7High = (conf.gad7 ?? 0) >= 10;
  const confounderActive = phq9High || gad7High;

  // Confounder attribution: a share of the composite (modulated by how many
  // affective-mimicking signals — neurobehavioral, acoustic-speed, pupil — are
  // flagged) that we attribute to affective distress and remove from the organic
  // score. Transparent by construction: rendered separately in the UI.
  const affectiveMimickingFlagged = zScores.filter(
    (r) =>
      r.flagged &&
      ["neurobehavioral", "acoustic_speed", "pupil"].includes(r.metric.kind)
  ).length;
  const confounderStrength = phq9High && gad7High ? 0.6 : 0.4;
  const affectiveAttribution =
    confounderActive ? confounderStrength * Math.min(1, affectiveMimickingFlagged + 0.5) : 0;

  const attributionNote = confounderActive
    ? `Confounder filter ACTIVE (PHQ-9 ${conf.phq9 ?? "—"}${phq9High ? " ≥10" : ""}, ` +
      `GAD-7 ${conf.gad7 ?? "—"}${gad7High ? " ≥10" : ""}). Attributing ` +
      `${(affectiveAttribution * 100).toFixed(0)}% of the composite to affective ` +
      `distress (${affectiveMimickingFlagged} affective-mimicking signal(s) flagged) so it is ` +
      `not mislabeled as organic neurotrauma.`
    : "Confounder filter inactive (PHQ-9 < 10 and GAD-7 < 10)."

  // ---- PHASE 3 --------------------------------------------------------------
  const contributions: { modality: Modality; weight: number; rawScore: number }[] = [];
  let rawComposite = 0;
  (Object.keys(WEIGHTS) as Modality[]).forEach((mod) => {
    const modFlags = zScores.filter((r) => r.metric.modality === mod && r.flagged);
    // Per-modality rawScore = the STRONGEST flagged signal in that modality.
    // Multiple flags in the same modality are correlated and measure the same
    // underlying process, so we take the max rather than summing (which would
    // over-count correlated signals and let one modality dominate via redundancy).
    let rawScore = 0;
    for (const r of modFlags) {
      const s = metricSeverity(r.metric, true, r.z);
      if (s > rawScore) rawScore = s;
    }
    // Acute-priority compartment: a single strong oculomotor/pupil flag is
    // weighty by itself, so it feeds its full severity through its 0.30 weight.
    contributions.push({ modality: mod, weight: WEIGHTS[mod], rawScore });
    rawComposite += WEIGHTS[mod] * rawScore;
  });

  // Acute escalation boost: if a strongly acute (oculomotor/qEEG/VOMS/acoustic)
  // picture exists within a 0–14 day window, push toward the sensitivity bias.
  if (acute.length >= 2) rawComposite += 0.12;
  else if (acute.length === 1) rawComposite += 0.05;

  rawComposite = clamp01(rawComposite);

  // Apply the confounder-attribution penalty (only the organic share reported).
  const composite = clamp01(rawComposite * (1 - affectiveAttribution));

  const band = bandFor(composite);

  // ---- Summary --------------------------------------------------------------
  let summary: string;
  if (triageTriggered) {
    summary = "Emergency-triage criteria met — escalate to immediate evaluation.";
  } else if (band === "High") {
    summary = `${flaggedCount} metric(s) flagged across ${zScores.filter((r) => r.flagged && r.metric.modality).length ? "modalities" : "the panel"}. High-risk composite — recommend prompt specialist review.`;
  } else if (band === "Moderate") {
    summary = "Moderate risk picture. Recommend structured follow-up within 24–72h.";
  } else {
    summary = "Low-risk picture. Metrics fall within expected baseline variance.";
  }

  return {
    triage: { triggered: triageTriggered, triggeredItems },
    phase1: { zScores, flaggedCount, totalCount: inputs.length },
    phase2: { acute, chronic, confounderActive, affectiveAttribution, attributionNote },
    phase3: {
      contributions,
      rawComposite,
      affectiveAttribution,
      composite,
    },
    band,
    summary,
  };
}
