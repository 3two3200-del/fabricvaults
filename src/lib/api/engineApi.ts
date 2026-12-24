/**
 * OcuCognitive Engine — HTTP API (framework-free)
 * ================================================
 *
 * HTTP layer for the OcuCognitive Engine's merged grading pipeline (Option 3, phase 1).
 * It imports the SAME pure modules the live site client uses — concussion.ts
 * (optical engine: thresholds, weights, bands, protocols, triage rules,
 * disclaimers) and mergedEngine.ts (symptom checklist + 40/60 blend + consumer
 * red flags) — and derives every value it serves from those modules' exports.
 * Nothing here re-implements or hardcodes engine logic, so the JSON API and the
 * live /assess flow can never disagree (single source of truth).
 *
 * Merged contract (v2.0-pending-validation):
 *   POST /api/engine/grade accepts { metrics?, symptoms?, triage?, findings? }
 *     - metrics-only  → combined = optical composite, bit-identical to v1.
 *     - symptoms-only → combined = symptom index alone (symptom basis).
 *     - both          → combined = 0.4·symptomIndex + 0.6·opticalComposite
 *                       (blended basis), owner-ratified.
 *     - triage.professional criteria override grade/protocol (unchanged);
 *       triage.consumerRedFlags are advisory only (seekCareAdvised).
 *     - findings.pupilsUnequalOrAbsent → emergency pathway + minimum Grade 3
 *       (findings.pupilsUnequalOrAbsent is also accepted inside `triage`);
 *       findings.severeVisualFindings → minimum Grade 2 + no same-day return.
 *       Both are hard overrides evaluated after triage and before grading, and
 *       both are explained in the response's `overrides` array.
 *     - Grade cut-offs come from GRADE_BANDS in concussion.ts (one source) and
 *       are re-served verbatim by GET /api/engine.
 *   The graded response is additive to the v1 contract; every field added by the
 *   bugfix pass is listed in GET /api/engine's `overrides.responseFields` /
 *   `noSymptoms` blocks.
 *
 * This TanStack Start version (1.168, RSC build) has no file-based API route
 * mechanism (`createAPIFileRoute` is not exported), so these are plain
 * Request → Response handlers dispatched by serve.ts (the Bun server wrapper
 * that owns port 3000) at /api/engine and /api/engine/grade. The route modules
 * under src/routes/api/ re-export these handlers and document the endpoints.
 *
 * CORS: the Bolt-hosted consumer (https://neurocheckpro.bolt.host) is the one
 * cross-origin client. Only that origin gets Access-Control-Allow-* headers;
 * same-origin requests (no Origin header / same site) need none. Preflight
 * (OPTIONS) is answered explicitly per endpoint.
 */

import {
  DISCLAIMERS,
  EMERGENCY_CRITERIA,
  EMERGENCY_OVERRIDE_PROTOCOL,
  ENGINE_VERSION,
  GRADE_1_MAX_COMPOSITE,
  GRADE_1_MAX_SCORE,
  GRADE_2_LAST_COMPOSITE,
  GRADE_2_MAX_SCORE,
  GRADE_BANDS,
  GRADE_SCHEME,
  METRIC_META,
  METRIC_WEIGHTS,
  PROTOCOLS,
  PUPIL_OVERRIDE_PROTOCOL,
  SINGLE_METRIC_MIN_GRADE_2,
  SINGLE_METRIC_MIN_GRADE_3,
  type EmergencyFindings,
  type OpticalMetricName,
} from "../concussion";
import {
  BLEND_WEIGHTS,
  CONSUMER_RED_FLAGS,
  NO_SYMPTOMS_ADVICE,
  NO_SYMPTOMS_LABEL,
  SEVERE_VISUAL_FINDINGS,
  SEVERE_SYMPTOM_MIN,
  SYMPTOM_ITEMS,
  SYMPTOM_PROMPT,
  SYMPTOM_SCALE,
  VISUAL_SYMPTOM_KEYS,
  runMergedAssessment,
  type ClinicalFindings,
  type ConsumerRedFlagAnswers,
  type ConsumerRedFlagKey,
  type MergedAssessmentResult,
  type SevereVisualFindingKey,
  type SymptomKey,
  type SymptomScores,
} from "../mergedEngine";

/* ------------------------------------------------------------------ */
/* Identity / versioning                                               */
/* ------------------------------------------------------------------ */

export const ENGINE_NAME = "ocucognitive-engine";

/** The one cross-origin consumer allowed to read the API. Requests without an
 *  Origin header (curl, server-to-server, same-origin browsers) need no CORS. */
export const API_ALLOWED_ORIGINS: ReadonlySet<string> = new Set([
  "https://neurocheckpro.bolt.host",
]);

/* ------------------------------------------------------------------ */
/* Deterministic config hash                                           */
/* ------------------------------------------------------------------ */

/** FNV-1a 32-bit → 8-hex-digit. Deterministic across processes/runs. */
export function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Stable, key-ordered JSON of every engine-config value the GET endpoint
 *  serves. The schemaHash in responses is fnv1a over this string, so clients
 *  can detect any change to thresholds/weights/bands/triage/disclaimers. */
function configHashSource(): string {
  const payload = buildEngineConfig();
  const ordered: Record<string, unknown> = {};
  for (const key of [
    "engine",
    "version",
    "thresholds",
    "weights",
    "blend",
    "symptoms",
    "bands",
    "overrides",
    "triage",
    "disclaimers",
  ] as const) {
    ordered[key] = payload[key];
  }
  return JSON.stringify(ordered);
}

export function schemaHash(): string {
  return fnv1a(configHashSource());
}

/* ------------------------------------------------------------------ */
/* Engine config payload (GET /api/engine) — all derived from the modules */
/* ------------------------------------------------------------------ */

interface EngineConfig {
  engine: string;
  version: string;
  thresholds: {
    composite: {
      grade1MaxComposite: number; // Grade 1 ⇔ composite ≤ this
      grade2MaxComposite: number; // Grade 2 ⇔ composite in (grade1Max..this]
      grade3MinComposite: number; // Grade 3 ⇔ composite ≥ this
      grade1MaxScore: number; // engine constant: score < this ⇒ Grade 1
      grade2MaxScore: number; // engine constant: score ≥ this ⇒ Grade 3
      bandRanges: string[];
    };
    singleMetricEscalators: {
      minGrade2: number; // any optical metric ≥ 80 ⇒ grade raised to at least Grade 2
      minGrade3: number; // any optical metric ≥ 93 ⇒ grade raised to at least Grade 3
    };
  };
  weights: Record<OpticalMetricName, number> & { total: number };
  blend: {
    weights: { symptoms: number; optical: number };
    formula: string;
    fallbacks: {
      metricsOnly: string;
      symptomsOnly: string;
    };
  };
  symptoms: {
    prompt: string;
    scale: { min: number; max: number; legend: string };
    mapping: string;
    index: string;
    items: { key: string; label: string }[];
  };
  bands: {
    grade: number;
    label: string;
    title: string;
    range: string;
    minComposite: number;
    maxComposite: number;
    protocol: { id: string; title: string; summary: string; steps: string[] };
  }[];
  /**
   * Hard overrides evaluated after the emergency-triage criteria and before the
   * normal grade result (bug-list items 3/14). Additive config block.
   */
  overrides: {
    /** Evaluation order, highest priority first. */
    order: string[];
    rules: {
      rule: string;
      condition: string;
      effect: string;
      minGrade?: number;
      noSameDayReturnPlay: boolean;
      requestFields: string[];
      protocol?: { id: string; title: string; summary: string; steps: string[] };
    }[];
    severeVisual: {
      symptomItems: { key: string; label: string }[];
      severeRatingMin: number;
      reportedFindingKeys: { key: string; label: string }[];
    };
    singleMetricEscalators: { minGrade2: number; minGrade3: number };
    /** Structured explanation of every applied rule, highest priority first. */
    responseFields: string[];
  };
  noSymptoms: {
    /** Response marker + label when the checklist was submitted all-zero. */
    responseField: string;
    label: string;
    advice: string;
  };
  triage: {
    overridesGradeAndProtocol: boolean;
    criteria: { key: string; label: string }[];
    overrideProtocol: { id: string; title: string; summary: string; steps: string[] };
    consumerRedFlags: {
      advisoryOnly: boolean;
      neverOverridesGradeOrProtocol: boolean;
      responseFields: string[];
      items: { key: string; label: string }[];
    };
  };
  disclaimers: typeof DISCLAIMERS;
}

/** Build the engine-config object entirely from the engine module exports. */
export function buildEngineConfig(): EngineConfig {
  return {
    engine: ENGINE_NAME,
    version: ENGINE_VERSION,
    thresholds: {
      composite: {
        grade1MaxComposite: GRADE_1_MAX_COMPOSITE,
        grade2MaxComposite: GRADE_2_LAST_COMPOSITE,
        grade3MinComposite: GRADE_2_MAX_SCORE,
        grade1MaxScore: GRADE_1_MAX_SCORE,
        grade2MaxScore: GRADE_2_MAX_SCORE,
        bandRanges: GRADE_SCHEME.map((g) => g.range),
      },
      singleMetricEscalators: {
        minGrade2: SINGLE_METRIC_MIN_GRADE_2,
        minGrade3: SINGLE_METRIC_MIN_GRADE_3,
      },
    },
    weights: {
      ...METRIC_WEIGHTS,
      total: Object.values(METRIC_WEIGHTS).reduce((s, w) => s + w, 0),
    },
    blend: {
      weights: { symptoms: BLEND_WEIGHTS.symptoms, optical: BLEND_WEIGHTS.optical },
      formula: "combined = 0.4 × symptomIndex + 0.6 × opticalComposite (both blocks present)",
      fallbacks: {
        metricsOnly: "combined = opticalComposite (identical to the v1 engine)",
        symptomsOnly: "combined = symptomIndex (symptom-only basis)",
      },
    },
    symptoms: {
      prompt: SYMPTOM_PROMPT,
      scale: { min: SYMPTOM_SCALE.min, max: SYMPTOM_SCALE.max, legend: SYMPTOM_SCALE.legend },
      mapping: "value / 6 × 100, rounded to nearest integer (0,17,33,50,67,83,100)",
      index: "mean of answered items (unanswered excluded); absent when no items answered",
      items: SYMPTOM_ITEMS.map((s) => ({ key: s.key, label: s.label })),
    },
    bands: GRADE_BANDS.map((b) => ({
      grade: b.grade,
      label: b.label,
      title: b.title,
      range: b.range,
      minComposite: b.minComposite,
      maxComposite: b.maxComposite,
      protocol: PROTOCOLS[b.grade],
    })),
    overrides: {
      order: ["emergency-triage", "pupil-abnormality", "severe-visual-finding", "single-metric-escalator"],
      rules: [
        {
          rule: "emergency-triage",
          condition: "any EMERGENCY_CRITERIA flag is present (locOver1Min, gcsUnder13, worseningDiplopia, severeCervicalTenderness)",
          effect: "emergency-pathway (overrides grade and protocol)",
          noSameDayReturnPlay: true,
          requestFields: ["triage"],
        },
        {
          rule: "pupil-abnormality",
          condition: "pupils unequal or absent",
          effect: "emergency-pathway (do not continue testing) + minimum Grade 3",
          minGrade: 3,
          noSameDayReturnPlay: true,
          requestFields: ["findings.pupilsUnequalOrAbsent", "triage.pupilsUnequalOrAbsent"],
          protocol: PUPIL_OVERRIDE_PROTOCOL,
        },
        {
          rule: "severe-visual-finding",
          condition: `any visual finding rated Severe (checklist item ${VISUAL_SYMPTOM_KEYS.join(" / ")} at ${SEVERE_SYMPTOM_MIN}–6, or a reported severe visual finding key)`,
          effect: "minimum Grade 2 + no same-day return to play",
          minGrade: 2,
          noSameDayReturnPlay: true,
          requestFields: ["symptoms", "findings.severeVisualFindings"],
        },
        {
          rule: "single-metric-escalator",
          condition: `any optical metric ≥ ${SINGLE_METRIC_MIN_GRADE_2} (≥ ${SINGLE_METRIC_MIN_GRADE_3} forces Grade 3)`,
          effect: "minimum grade raised",
          minGrade: 2,
          noSameDayReturnPlay: true,
          requestFields: ["metrics"],
        },
      ],
      severeVisual: {
        symptomItems: SYMPTOM_ITEMS.filter((s) =>
          (VISUAL_SYMPTOM_KEYS as readonly string[]).includes(s.key),
        ).map((s) => ({ key: s.key, label: s.label })),
        severeRatingMin: SEVERE_SYMPTOM_MIN,
        reportedFindingKeys: SEVERE_VISUAL_FINDINGS.map((f) => ({ key: f.key, label: f.label })),
      },
      singleMetricEscalators: {
        minGrade2: SINGLE_METRIC_MIN_GRADE_2,
        minGrade3: SINGLE_METRIC_MIN_GRADE_3,
      },
      responseFields: [
        "override",
        "overrideApplied",
        "overrides",
        "noSameDayReturnPlay",
        "gradeInformationalOnly",
        "protocolBasis",
        "outcome",
        "outcomeLabel",
        "outcomeDetail",
      ],
    },
    noSymptoms: {
      responseField: "noSymptoms",
      label: NO_SYMPTOMS_LABEL,
      advice: NO_SYMPTOMS_ADVICE,
    },
    triage: {
      overridesGradeAndProtocol: true,
      criteria: EMERGENCY_CRITERIA.map((c) => ({ key: c.key, label: c.label })),
      overrideProtocol: EMERGENCY_OVERRIDE_PROTOCOL,
      consumerRedFlags: {
        advisoryOnly: true,
        neverOverridesGradeOrProtocol: true,
        responseFields: ["seekCareAdvised", "seekCareItems"],
        items: CONSUMER_RED_FLAGS.map((f) => ({ key: f.key, label: f.label })),
      },
    },
    disclaimers: DISCLAIMERS,
  };
}

export function engineData(): EngineConfig & { schemaHash: string } {
  return { ...buildEngineConfig(), schemaHash: schemaHash() };
}

/* ------------------------------------------------------------------ */
/* Grading endpoint (POST /api/engine/grade)                           */
/* ------------------------------------------------------------------ */

const METRIC_KEYS: OpticalMetricName[] = ["pupillary", "saccade", "pursuit", "convergence"];
const TRIAGE_KEYS: (keyof EmergencyFindings)[] = [
  "locOver1Min",
  "gcsUnder13",
  "worseningDiplopia",
  "severeCervicalTenderness",
];
const SYMPTOM_KEYS: ReadonlySet<string> = new Set(SYMPTOM_ITEMS.map((s) => s.key));
const RED_FLAG_KEYS: ReadonlySet<string> = new Set(CONSUMER_RED_FLAGS.map((f) => f.key));

export type GradeApiError = {
  ok: false;
  status: 400;
  body: { ok: false; error: { code: string; message: string; fields?: string[] } };
};

export type GradeApiBody = {
  ok: true;
  engine: string;
  version: string;
  schemaHash: string;
  composite: number;
  basis: string;
  grade: number;
  gradeLabel: string;
  gradeTitle: string;
  gradeInformationalOnly: boolean;
  triageTriggered: boolean;
  triggeredItems: string[];
  overrideApplied: boolean;
  override: { rule: string; effect: string; minGrade?: number; source: string; finding: string; reason: string } | null;
  overrides: { rule: string }[];
  protocolBasis: string;
  noSameDayReturnPlay: boolean;
  noSymptoms: boolean;
  outcome: string;
  outcomeLabel: string;
  outcomeDetail: string | null;
  seekCareAdvised: boolean;
  seekCareReason: string | null;
  seekCareItems: { key: string; label: string }[];
  protocol: { id: string; title: string; summary: string; steps: string[] };
  metrics: unknown[];
  opticalComposite?: number;
  symptomIndex?: number;
};

export type GradeApiSuccess = {
  ok: true;
  body: GradeApiBody;
};

/** Coerce a triage field to a boolean: booleans pass through; the strings
 *  "true"/"1"/"yes" and "false"/"0"/"no" (case-insensitive) and numbers are
 *  accepted; anything else is invalid. */
function coerceBool(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (v === "true" || v === "1" || v === "yes") return true;
    if (v === "false" || v === "0" || v === "no") return false;
  }
  return null;
}

/**
 * Validate + grade a merged request. Reuses runMergedAssessment() from the
 * engine modules — the exact same computation the live /assess client runs
 * (optical path), plus the symptom/blend logic (merged engine).
 *
 * Accepted shape: { metrics?, symptoms?, triage? }
 *   metrics  — object with the four 0–100 numeric keys (required when present).
 *   symptoms — object of { [itemKey]: integer 0–6 } ratings, partial allowed.
 *   triage   — { professional flags…, consumerRedFlags?: { [flagKey]: boolean } }
 * At least one of `metrics`/`symptoms` must be present.
 */
export function gradeFromJson(json: unknown): GradeApiSuccess | GradeApiError {
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return {
      ok: false,
      status: 400,
      body: {
        ok: false,
        error: {
          code: "INVALID_BODY",
          message:
            "Request body must be a JSON object: { metrics?: {pupillary, saccade, pursuit, convergence}, symptoms?: { [itemKey]: 0..6 }, triage?: {...} }.",
        },
      },
    };
  }
  const raw = json as Record<string, unknown>;

  // 1) metrics — OPTIONAL; when present, all four keys required, finite
  //    numbers, then clamped 0–100 (v1 behavior unchanged).
  const rawMetrics = raw.metrics;
  const metricErrors: string[] = [];
  let metricsPresent = false;
  const metricValues: Record<OpticalMetricName, number> = {} as Record<OpticalMetricName, number>;
  if (rawMetrics === undefined) {
    metricsPresent = false;
  } else if (typeof rawMetrics !== "object" || rawMetrics === null || Array.isArray(rawMetrics)) {
    metricErrors.push(
      "metrics: expected an object with numeric 0–100 keys: pupillary, saccade, pursuit, convergence.",
    );
  } else {
    const m = rawMetrics as Record<string, unknown>;
    metricsPresent = true;
    for (const key of METRIC_KEYS) {
      const v = m[key];
      if (typeof v !== "number" || !Number.isFinite(v)) {
        metricErrors.push(`metrics.${key}: expected a finite number (0–100), got ${JSON.stringify(v)}`);
      } else {
        metricValues[key] = Math.min(100, Math.max(0, v)); // clamp
      }
    }
  }
  if (metricErrors.length > 0) {
    return {
      ok: false,
      status: 400,
      body: { ok: false, error: { code: "INVALID_METRICS", message: "One or more metrics are invalid.", fields: metricErrors } },
    };
  }

  // 2) symptoms — OPTIONAL; { [itemKey]: integer 0–6 }; unknown keys and
  //    out-of-range/non-integer values are rejected (not clamped — the legend
  //    is a 0–6 button scale and the API must not silently rewrite ratings).
  const rawSymptoms = raw.symptoms;
  const symptomErrors: string[] = [];
  const symptomScores: SymptomScores = {};
  let symptomsPresent = false;
  if (rawSymptoms !== undefined) {
    if (typeof rawSymptoms !== "object" || rawSymptoms === null || Array.isArray(rawSymptoms)) {
      symptomErrors.push("symptoms: expected an object of { [itemKey]: integer 0–6 } ratings.");
    } else {
      const s = rawSymptoms as Record<string, unknown>;
      for (const [key, value] of Object.entries(s)) {
        if (!SYMPTOM_KEYS.has(key)) {
          symptomErrors.push(
            `symptoms.${key}: unknown symptom key (expected one of ${[...SYMPTOM_KEYS].join(", ")}).`,
          );
          continue;
        }
        if (typeof value !== "number" || !Number.isInteger(value) || value < SYMPTOM_SCALE.min || value > SYMPTOM_SCALE.max) {
          symptomErrors.push(
            `symptoms.${key}: expected an integer ${SYMPTOM_SCALE.min}–${SYMPTOM_SCALE.max}, got ${JSON.stringify(value)}`,
          );
          continue;
        }
        symptomScores[key as SymptomKey] = value;
      }
      symptomsPresent = Object.keys(s).length > 0;
    }
  }
  if (symptomErrors.length > 0) {
    return {
      ok: false,
      status: 400,
      body: { ok: false, error: { code: "INVALID_SYMPTOMS", message: "One or more symptom ratings are invalid.", fields: symptomErrors } },
    };
  }

  // 2b) findings — OPTIONAL hard-override signs (bug-list item 3): unequal or
  //     absent pupils, and visual findings rated Severe that are not checklist
  //     items. Unknown keys / unknown finding keys are rejected.
  const rawFindings = raw.findings;
  const findingErrors: string[] = [];
  const findings: ClinicalFindings = {};
  if (rawFindings !== undefined) {
    if (rawFindings === null || typeof rawFindings !== "object" || Array.isArray(rawFindings)) {
      findingErrors.push(
        "findings: expected an object with `pupilsUnequalOrAbsent` (boolean) and/or `severeVisualFindings` (array of finding keys).",
      );
    } else {
      const f = rawFindings as Record<string, unknown>;
      for (const key of Object.keys(f)) {
        if (key !== "pupilsUnequalOrAbsent" && key !== "severeVisualFindings") {
          findingErrors.push(`findings.${key}: unknown finding key.`);
        }
      }
      if (f.pupilsUnequalOrAbsent !== undefined) {
        const b = coerceBool(f.pupilsUnequalOrAbsent);
        if (b === null) {
          findingErrors.push(
            `findings.pupilsUnequalOrAbsent: expected a boolean (or "true"/"false"/1/0), got ${JSON.stringify(f.pupilsUnequalOrAbsent)}`,
          );
        } else if (b) {
          findings.pupilsUnequalOrAbsent = true;
        }
      }
      if (f.severeVisualFindings !== undefined) {
        if (!Array.isArray(f.severeVisualFindings)) {
          findingErrors.push(
            "findings.severeVisualFindings: expected an array of finding keys " +
              `(${SEVERE_VISUAL_FINDINGS.map((x) => x.key).join(", ")}).`,
          );
        } else {
          const keys: SevereVisualFindingKey[] = [];
          for (const value of f.severeVisualFindings) {
            if (
              typeof value !== "string" ||
              !SEVERE_VISUAL_FINDINGS.some((x) => x.key === (value as SevereVisualFindingKey))
            ) {
              findingErrors.push(
                `findings.severeVisualFindings: unknown finding key ${JSON.stringify(value)} (expected one of ${SEVERE_VISUAL_FINDINGS.map((x) => x.key).join(", ")}).`,
              );
              continue;
            }
            if (!keys.includes(value as SevereVisualFindingKey)) {
              keys.push(value as SevereVisualFindingKey);
            }
          }
          if (keys.length > 0) findings.severeVisualFindings = keys;
        }
      }
    }
  }
  if (findingErrors.length > 0) {
    return {
      ok: false,
      status: 400,
      body: {
        ok: false,
        error: {
          code: "INVALID_FINDINGS",
          message: "One or more hard-override findings are invalid.",
          fields: findingErrors,
        },
      },
    };
  }

  // 3) at least one evidence block is required.
  if (!metricsPresent && !symptomsPresent) {
    return {
      ok: false,
      status: 400,
      body: {
        ok: false,
        error: {
          code: "INVALID_BODY",
          message: "Request must include `metrics`, `symptoms`, or both — there is no evidence to grade.",
        },
      },
    };
  }

  // 4) triage — optional; professional flags boolean-ized (missing ⇒ false);
  //    consumerRedFlags nested object, also boolean-ized, advisory only.
  const rawTriage = raw.triage ?? {};
  const triageErrors: string[] = [];
  const triage: EmergencyFindings = {
    locOver1Min: false,
    gcsUnder13: false,
    worseningDiplopia: false,
    severeCervicalTenderness: false,
  };
  const consumerRedFlags: ConsumerRedFlagAnswers = {};
  if (rawTriage !== null && typeof rawTriage === "object" && !Array.isArray(rawTriage)) {
    const t = rawTriage as Record<string, unknown>;
    for (const key of TRIAGE_KEYS) {
      if (t[key] === undefined) continue; // absent ⇒ false (not triggered)
      const b = coerceBool(t[key]);
      if (b === null) {
        triageErrors.push(
          `triage.${key}: expected a boolean (or "true"/"false"/1/0), got ${JSON.stringify(t[key])}`,
        );
      } else {
        triage[key] = b;
      }
    }
    // `pupilsUnequalOrAbsent` is a hard-override sign, NOT one of the four
    // emergency-triage criteria (that list is unchanged). It is accepted here
    // as an alias of findings.pupilsUnequalOrAbsent because callers treat it as
    // a triage-level finding (bug-list item 3).
    if (t.pupilsUnequalOrAbsent !== undefined) {
      const b = coerceBool(t.pupilsUnequalOrAbsent);
      if (b === null) {
        triageErrors.push(
          `triage.pupilsUnequalOrAbsent: expected a boolean (or "true"/"false"/1/0), got ${JSON.stringify(t.pupilsUnequalOrAbsent)}`,
        );
      } else if (b) {
        findings.pupilsUnequalOrAbsent = true;
      }
    }
    const rf = t.consumerRedFlags;
    if (rf !== undefined) {
      if (rf === null || typeof rf !== "object" || Array.isArray(rf)) {
        triageErrors.push("triage.consumerRedFlags: expected an object with boolean flags.");
      } else {
        for (const [key, value] of Object.entries(rf as Record<string, unknown>)) {
          if (!RED_FLAG_KEYS.has(key)) {
            triageErrors.push(
              `triage.consumerRedFlags.${key}: unknown flag (expected one of ${[...RED_FLAG_KEYS].join(", ")}).`,
            );
            continue;
          }
          const b = coerceBool(value);
          if (b === null) {
            triageErrors.push(
              `triage.consumerRedFlags.${key}: expected a boolean (or "true"/"false"/1/0), got ${JSON.stringify(value)}`,
            );
          } else {
            consumerRedFlags[key as ConsumerRedFlagKey] = b;
          }
        }
      }
    }
  } else if (rawTriage !== undefined) {
    triageErrors.push("triage: expected an object with boolean flags.");
  }
  if (triageErrors.length > 0) {
    return {
      ok: false,
      status: 400,
      body: { ok: false, error: { code: "INVALID_TRIAGE", message: "One or more triage flags are invalid.", fields: triageErrors } },
    };
  }

  // 5) run the SAME merged engine the client surfaces share.
  const metrics = metricsPresent
    ? METRIC_KEYS.map((key) => ({
        name: key,
        label: METRIC_META[key].label,
        value: metricValues[key],
        confidence: "high" as const, // API-supplied values are treated as measured inputs
        note: METRIC_META[key].what,
      }))
    : [];
  const result = runMergedAssessment({
    emergency: triage,
    consumerRedFlags,
    metrics,
    symptoms: symptomsPresent ? symptomScores : undefined,
    findings,
  });

  return { ok: true, body: gradeToJson(result, schemaHash()) };
}

/** Shape the merged engine result into the API JSON response. */
export function gradeToJson(result: MergedAssessmentResult, hash: string) {
  const triageTriggered = result.emergency.triggered;
  const grade = result.grade;
  const opticalGrade = result.opticalGrade;
  // The ENGINE decides the operative protocol (triage > pupil override > grade);
  // the API only mirrors it, so the two can never disagree.
  const protocol = result.protocol;
  const overrideApplied = result.overrides.length > 0;
  const body: Record<string, unknown> = {
    ok: true,
    engine: ENGINE_NAME,
    version: ENGINE_VERSION,
    schemaHash: hash,
    composite: result.composite,
    basis: result.basis,
    grade: grade.grade,
    gradeLabel: grade.label,
    gradeTitle: grade.title,
    // True when an override rule (triage, pupil, no-symptoms) — not the plain
    // band result — is the operative output, exactly as the live UI treats it.
    gradeInformationalOnly:
      triageTriggered || result.protocolBasis === "pupil-abnormality-override" || result.outcome === "no-symptoms-reported",
    triageTriggered,
    triggeredItems: result.emergency.criteria,
    // ---- hard overrides: structured explanations (bug-list items 3 + 14) ----
    overrideApplied,
    override: result.primaryOverride,
    overrides: result.overrides,
    protocolBasis: result.protocolBasis,
    noSameDayReturnPlay: result.noSameDayReturnPlay,
    // ---- zero-symptoms outcome (bug-list item 7) ----
    noSymptoms: result.noSymptoms,
    outcome: result.outcome,
    outcomeLabel: result.outcomeLabel,
    outcomeDetail: result.outcomeDetail,
    // Advisory consumer red flags + whether care is advised for THIS result
    // (bug-list item 6: tracks grade/overrides, not just the red flags).
    seekCareAdvised: result.seekCare.advised,
    seekCareReason: result.seekCare.reason,
    seekCareItems: result.seekCare.items,
    protocol,
    metrics: opticalGrade
      ? opticalGrade.contributions.map((c) => ({
          name: c.metric,
          label: METRIC_META[c.metric].label,
          value: c.value,
          weight: METRIC_WEIGHTS[c.metric],
          contribution: Number(c.contribution.toFixed(2)),
          confidence: result.metrics.find((mm) => mm.name === c.metric)?.confidence ?? "low",
        }))
      : [],
  };
  if (result.opticalComposite !== null) body.opticalComposite = result.opticalComposite;
  if (result.symptomIndex !== null) body.symptomIndex = result.symptomIndex;
  return body as GradeApiBody;
}

/* ------------------------------------------------------------------ */
/* HTTP helpers (CORS, JSON responses, dispatch)                       */
/* ------------------------------------------------------------------ */

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

function originOf(request: Request): string | null {
  return request.headers.get("origin");
}

/** CORS headers for the given origin, or null when the origin is not on the
 *  allowlist (browser will block reads; we still serve the body rather than
 *  leak 403s to a potentially legitimate non-browser caller). */
function corsHeadersFor(origin: string | null): Headers | null {
  if (origin && API_ALLOWED_ORIGINS.has(origin)) {
    return new Headers({ "access-control-allow-origin": origin, vary: "Origin" });
  }
  return null;
}

function jsonResponse(status: number, body: unknown, request: Request): Response {
  const headers = new Headers(JSON_HEADERS);
  const cors = corsHeadersFor(originOf(request));
  if (cors) for (const [k, v] of cors.entries()) headers.set(k, v);
  else if (originOf(request)) headers.set("vary", "Origin");
  return new Response(JSON.stringify(body), { status, headers });
}

/** OPTIONS preflight for the API endpoints. Only allowlisted origins get the
 *  green light; the 204 is returned regardless so disallowed browsers see the
 *  CORS failure (not a confusing 405). */
function preflightResponse(request: Request): Response {
  const origin = originOf(request);
  const headers = new Headers();
  if (origin && API_ALLOWED_ORIGINS.has(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
    headers.set("access-control-allow-headers", "Content-Type, Accept");
    headers.set("access-control-max-age", "86400");
  }
  headers.set("vary", "Origin");
  headers.set("content-type", "text/plain; charset=utf-8");
  return new Response(null, { status: 204, headers });
}

/** Top-level dispatcher used by serve.ts for both /api/engine and
 *  /api/engine/grade. Handles OPTIONS preflight itself. */
export async function engineApiFetch(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method === "OPTIONS") return preflightResponse(request);

  if (pathname === "/api/engine" && request.method === "GET") {
    return jsonResponse(200, engineData(), request);
  }
  if (pathname === "/api/engine/grade" && request.method === "POST") {
    let parsed: unknown;
    try {
      parsed = await request.json();
    } catch {
      return jsonResponse(400, {
        ok: false,
        error: { code: "INVALID_JSON", message: "Request body must be valid JSON." },
      }, request);
    }
    const graded = gradeFromJson(parsed);
    return graded.ok
      ? jsonResponse(200, graded.body, request)
      : jsonResponse(graded.status, graded.body, request);
  }

  return jsonResponse(404, {
    ok: false,
    error: { code: "NOT_FOUND", message: `No API handler for ${request.method} ${pathname}.` },
  }, request);
}