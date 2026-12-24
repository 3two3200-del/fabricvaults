/**
 * Engine drift check (merged engine, v2.0-pending-validation)
 * ===========================================================
 *
 * Proves, from one script:
 *
 *  (a) OLD-CONTRACT PARITY — a metrics(+triage)-only request to the merged API
 *      returns EXACTLY the same composite/grade/protocol as the v1 engine
 *      (runAssessment from concussion.ts). The merged engine must be a
 *      bit-identical superset of the optical engine, never a regression.
 *  (b) SYMPTOM INDEX MATH — 0–6 → 0–100 mapping and the mean-of-answered rule
 *      at boundaries: all-0 → 0, all-6 → 100, half-answered → 50, single-answer
 *      → that item's value, unanswered excluded.
 *  (c) BLEND MATH — 0.40·symptomIndex + 0.60·opticalComposite at the grade
 *      boundaries (33/34 and 67/68) and optical single-metric escalators on top.
 *  (d) ADVISORY RED FLAGS — consumer red flags set seekCareAdvised without
 *      changing grade/composite/protocol.
 *  (e) VALIDATION — out-of-range / non-integer / unknown symptom keys, unknown
 *      finding keys and empty bodies are rejected 400.
 *  (f) BAND + OVERRIDE CONTRACT (bugfix group 1) — one shared band constant
 *      (item 12), all-Slight/all-Moderate/all-Severe placement (item 13),
 *      hard overrides with structured explanations (items 3 + 14), the
 *      no-symptoms outcome (item 7) and seekCareAdvised tracking the grade
 *      (item 6).
 *
 * Run from the site root:  bun scripts/engine-drift-check.ts
 */
import { runAssessment, METRIC_META, GRADE_BANDS, GRADE_SCHEME } from "../src/lib/concussion";
import {
  CONSUMER_RED_FLAGS,
  SYMPTOM_ITEMS,
  symptomIndex,
  symptomValueTo100,
  NO_SYMPTOMS_LABEL,
} from "../src/lib/mergedEngine";
import { gradeFromJson, engineData, type GradeApiBody } from "../src/lib/api/engineApi";

const NAMES = ["pupillary", "saccade", "pursuit", "convergence"] as const;
const ALL_ZERO: Record<string, number> = {};
const ALL_SIX: Record<string, number> = {};
const ALL_MODERATE: Record<string, number> = {};
const ALL_SLIGHT: Record<string, number> = {};
for (const s of SYMPTOM_ITEMS) {
  ALL_ZERO[s.key] = 0;
  ALL_SIX[s.key] = 6;
  ALL_MODERATE[s.key] = 4;
  ALL_SLIGHT[s.key] = 2;
}

let comparisons = 0;
let mismatches = 0;

function check(label: string, ok: boolean, detail?: unknown) {
  comparisons++;
  if (!ok) {
    mismatches++;
    console.error("FAIL", label, detail ?? "");
  } else {
    console.log("PASS", label);
  }
}

function apiGrade(body: Record<string, unknown>): GradeApiBody {
  const r = gradeFromJson(body);
  if (!r.ok) throw new Error("API rejected valid input: " + JSON.stringify(r.body));
  return r.body;
}

function opticalMetrics(metrics: Record<string, number>) {
  return NAMES.map((n) => ({
    name: n,
    label: METRIC_META[n].label,
    value: metrics[n],
    confidence: "high" as const,
    note: METRIC_META[n].what,
  }));
}

/** v1 engine result for the same metrics + triage (the reference contract). */
function v1Reference(metrics: Record<string, number>, triage: Record<string, unknown> = {}) {
  const c = runAssessment({ emergency: triage as never, metrics: opticalMetrics(metrics) });
  const proto = c.emergency.triggered ? "emergency-referral" : c.grade!.protocol.id;
  return { composite: c.grade!.score, grade: c.grade!.grade, protocol: proto };
}

/* ------------------------------------------------------------------ */
/* (a) old-contract parity: metrics-only ⇒ bit-identical to v1          */
/* ------------------------------------------------------------------ */

const parityCases: [Record<string, number>, Record<string, unknown>][] = [
  [{ pupillary: 34, saccade: 34, pursuit: 34, convergence: 34 }, {}], // composite 34 → Grade 2
  [{ pupillary: 33, saccade: 33, pursuit: 33, convergence: 33 }, {}], // composite 33 → Grade 1
  [{ pupillary: 67, saccade: 67, pursuit: 67, convergence: 67 }, {}], // composite 67 → Grade 2 (band widened, item 13)
  [{ pupillary: 68, saccade: 68, pursuit: 68, convergence: 68 }, {}], // composite 68 → Grade 3
  [{ pupillary: 100, saccade: 10, pursuit: 10, convergence: 10 }, {}], // single-metric ≥ 93 → Grade 3
  [{ pupillary: 80, saccade: 0, pursuit: 0, convergence: 0 }, {}], // single-metric ≥ 80 → Grade 2
  [{ pupillary: 5, saccade: 5, pursuit: 5, convergence: 5 }, { worseningDiplopia: true }], // triage override
  [{ pupillary: 0, saccade: 0, pursuit: 0, convergence: 0 }, {}], // floor
  [{ pupillary: 100, saccade: 100, pursuit: 100, convergence: 100 }, {}], // ceiling
];
for (let i = 0; i < 250; i++) {
  parityCases.push([
    {
      pupillary: Math.round(Math.random() * 100),
      saccade: Math.round(Math.random() * 100),
      pursuit: Math.round(Math.random() * 100),
      convergence: Math.round(Math.random() * 100),
    },
    {},
  ]);
}

for (const [m, t] of parityCases) {
  const a = apiGrade({ metrics: m, triage: t });
  const ref = v1Reference(m, t);
  const sameContract =
    a.composite === ref.composite && a.grade === ref.grade && a.protocol.id === ref.protocol;
  // seekCareAdvised now tracks the grade/overrides (item 6), so a metrics-only
  // result at Grade 2+ advises care even with no consumer red flags.
  const expectedSeekCare = a.grade >= 2 || t.worseningDiplopia === true;
  const worst = Math.max(...Object.values(m));
  const bandGrade =
    GRADE_BANDS.find((b) => ref.composite >= b.minComposite && ref.composite <= b.maxComposite)?.grade ?? 1;
  // An override entry appears when triage fired, or when a single-metric
  // escalator actually raised the grade above the band the composite gives.
  const escalatorApplied = (worst >= 93 && bandGrade < 3) || (worst >= 80 && worst < 93 && bandGrade < 2);
  const sameMeta =
    a.basis === "optical" &&
    a.triageTriggered === (t.worseningDiplopia === true) &&
    a.seekCareAdvised === expectedSeekCare &&
    a.noSymptoms === false &&
    a.protocolBasis === (t.worseningDiplopia === true ? "emergency-triage-override" : "grade") &&
    a.overrideApplied === (t.worseningDiplopia === true || escalatorApplied);
  check(
    `old-contract parity ${JSON.stringify(m)}${t.worseningDiplopia ? " +triage" : ""}`,
    sameContract && sameMeta,
    { api: { composite: a.composite, grade: a.grade, protocol: a.protocol.id, basis: a.basis, seekCareAdvised: a.seekCareAdvised }, ref },
  );
}

/* ------------------------------------------------------------------ */
/* (b) symptom index math at boundaries                                */
/* ------------------------------------------------------------------ */

check(
  "symptom mapping: 0→0, 1→17, 2→33, 3→50, 4→67, 5→83, 6→100",
  [0, 1, 2, 3, 4, 5, 6].every((v, i) => symptomValueTo100(v) === [0, 17, 33, 50, 67, 83, 100][i]),
);

check("symptomIndex all-0 answers → 0", symptomIndex(ALL_ZERO) === 0);
check("symptomIndex all-6 answers → 100", symptomIndex(ALL_SIX) === 100);
check(
  "symptomIndex half-answered (11×6 + 11 unanswered) → 100 (unanswered excluded)",
  symptomIndex(Object.fromEntries(SYMPTOM_ITEMS.slice(0, 11).map((s) => [s.key, 6]))) === 100,
);
check(
  "symptomIndex single answer (headache=4) → 67",
  symptomIndex({ headache: 4 }) === 67,
);
check(
  "symptomIndex 2 answers mixed (headache=6, pressure=0) → 50",
  symptomIndex({ headache: 6, pressure: 0 }) === 50,
);
check("symptomIndex no answers → null (block absent)", symptomIndex({}) === null);

// Symptoms-only API: composite = rounded symptom index, grade on the same bands.
const so = apiGrade({ symptoms: ALL_SIX });
check(
  "symptoms-only all-6 → composite 100 / grade 3 / basis symptom / no metrics array",
  so.composite === 100 && so.grade === 3 && so.basis === "symptom" && so.symptomIndex === 100 && Array.isArray(so.metrics) && so.metrics.length === 0,
  so,
);
const soHalf = apiGrade({
  symptoms: Object.fromEntries(SYMPTOM_ITEMS.slice(0, 11).map((s) => [s.key, 6])),
});
check(
  "symptoms-only 11 answered of 22 → composite 100 (unanswered excluded)",
  soHalf.composite === 100 && soHalf.symptomIndex === 100,
  soHalf,
);
const soLow = apiGrade({ symptoms: ALL_ZERO });
check(
  "symptoms-only all-0 → composite 0 / grade 1 (band result kept for the record)",
  soLow.composite === 0 && soLow.grade === 1,
);
// ITEM 7 — zero symptoms is its own outcome, never "Grade 1 · Mild".
check(
  "item 7: all-zero checklist → noSymptoms + 'No symptoms reported' outcome + monitoring advice",
  soLow.noSymptoms === true &&
    soLow.outcome === "no-symptoms-reported" &&
    soLow.outcomeLabel === NO_SYMPTOMS_LABEL &&
    typeof soLow.outcomeDetail === "string" &&
    (soLow.outcomeDetail as string).length > 0 &&
    soLow.gradeInformationalOnly === true,
  soLow,
);
const soLowOptics = apiGrade({ metrics: allSame(5), symptoms: ALL_ZERO });
check(
  "item 7: all-zero checklist + normal optics → no-symptoms outcome (no Grade 1 headline)",
  soLowOptics.noSymptoms === true && soLowOptics.outcome === "no-symptoms-reported",
  soLowOptics,
);
const soNoSymptomsHighOptics = apiGrade({ metrics: allSame(60), symptoms: ALL_ZERO });
check(
  "item 7: zero symptoms but a Grade 2 optical estimate stays a graded result (marker still set)",
  soNoSymptomsHighOptics.noSymptoms === true &&
    soNoSymptomsHighOptics.outcome === "graded" &&
    soNoSymptomsHighOptics.grade === 2,
  soNoSymptomsHighOptics,
);
const soMid = apiGrade({
  symptoms: Object.fromEntries(SYMPTOM_ITEMS.map((s, i) => [s.key, i < 11 ? 6 : 0])),
});
check(
  "symptoms-only half 0/half 6 → composite 50 / grade 2",
  soMid.composite === 50 && soMid.grade === 2 && soMid.basis === "symptom",
  soMid,
);

// ITEM 13 — all-Slight stays Grade 1, all-Moderate is Grade 2, all-Severe Grade 3.
const soSlight = apiGrade({ symptoms: ALL_SLIGHT });
check(
  "item 13: all-Slight (2 → composite 33) → Grade 1",
  soSlight.composite === 33 && soSlight.grade === 1 && soSlight.noSymptoms === false,
  soSlight,
);
const soModerate = apiGrade({ symptoms: ALL_MODERATE });
check(
  "item 13: all-Moderate (4 → composite 67) → Grade 2 (was Grade 3)",
  soModerate.composite === 67 && soModerate.grade === 2 && soModerate.protocol.id === "removal-serial",
  soModerate,
);
const soSevere = apiGrade({ symptoms: ALL_SIX });
check(
  "item 13: all-Severe (6 → composite 100) → Grade 3",
  soSevere.composite === 100 && soSevere.grade === 3 && soSevere.protocol.id === "emergency-referral",
  soSevere,
);
const soSevere5 = apiGrade({ symptoms: Object.fromEntries(SYMPTOM_ITEMS.map((s) => [s.key, 5])) });
check(
  "item 13: all-severe rated 5 (→ composite 83) → Grade 3",
  soSevere5.composite === 83 && soSevere5.grade === 3,
  soSevere5,
);

/* ------------------------------------------------------------------ */
/* (c) 40/60 blend correctness at grade boundaries                     */
/* ------------------------------------------------------------------ */

function allSame(v: number): Record<string, number> {
  return { pupillary: v, saccade: v, pursuit: v, convergence: v };
}
// With all four metrics equal, the re-normalized optical composite equals v.

const b1 = apiGrade({ metrics: allSame(55), symptoms: ALL_ZERO }); // 0.4·0 + 0.6·55 = 33 → Grade 1
check("blend 0.4·0 + 0.6·55 → composite 33 / grade 1", b1.composite === 33 && b1.grade === 1, b1);
const b2 = apiGrade({ metrics: allSame(57), symptoms: ALL_ZERO }); // 0.4·0 + 0.6·57 ≈ 34.2 → round 34 → Grade 2
check("blend 0.4·0 + 0.6·57 → composite 34 / grade 2 (boundary)", b2.composite === 34 && b2.grade === 2, b2);
const b3 = apiGrade({ metrics: allSame(40), symptoms: ALL_SIX }); // 0.4·100 + 0.6·40 = 64 → Grade 2
check("blend 0.4·100 + 0.6·40 → composite 64 / grade 2", b3.composite === 64 && b3.grade === 2, b3);
const b4 = apiGrade({ metrics: allSame(45), symptoms: ALL_SIX }); // 0.4·100 + 0.6·45 = 67 → Grade 2 (band widened, item 13)
check("blend 0.4·100 + 0.6·45 → composite 67 / grade 2 (boundary)", b4.composite === 67 && b4.grade === 2, b4);
const b4b = apiGrade({ metrics: allSame(47), symptoms: ALL_SIX }); // 0.4·100 + 0.6·47 = 68.2 → 68 → Grade 3
check(
  "blend 0.4·100 + 0.6·47 → composite 68 / grade 3 (boundary)",
  b4b.composite === 68 && b4b.grade === 3,
  b4b,
);
const b5 = apiGrade({ metrics: allSame(50), symptoms: { headache: 6, pressure: 0 } }); // 0.4·50 + 0.6·50 = 50
check("blend 0.4·50 + 0.6·50 → composite 50 / basis blended", b5.composite === 50 && b5.basis === "blended", b5);
const b6 = apiGrade({ metrics: { pupillary: 95, saccade: 0, pursuit: 0, convergence: 0 }, symptoms: ALL_ZERO }); // optical ≈ 29, combined ≈ 17, but metric 95 ≥ 93 → Grade 3 escalator
check(
  "blend optical single-metric escalator: metric 95 → grade 3 despite low combined",
  b6.composite === 17 && b6.grade === 3,
  b6,
);

/* ------------------------------------------------------------------ */
/* (d) consumer red flags are advisory — never change grade/protocol   */
/* ------------------------------------------------------------------ */

const rfBase = apiGrade({ metrics: allSame(50) });
const rf1 = apiGrade({ metrics: allSame(50), triage: { consumerRedFlags: { seizure: true } } });
check(
  "red flag seizure: seekCareAdvised true + item, grade/composite/protocol unchanged",
  rf1.seekCareAdvised === true &&
    rf1.seekCareItems.length === 1 &&
    rf1.seekCareItems[0].key === "seizure" &&
    rf1.seekCareItems[0].label === CONSUMER_RED_FLAGS.find((f) => f.key === "seizure")!.label &&
    rf1.grade === rfBase.grade &&
    rf1.composite === rfBase.composite &&
    rf1.protocol.id === rfBase.protocol.id,
  rf1,
);
const rf2 = apiGrade({
  metrics: allSame(50),
  triage: { consumerRedFlags: { lossOfConsciousness: true, clearFluid: true, oneSideWeakness: false } },
});
check(
  "red flags LOC+clearFluid (oneSideWeakness false): 2 items, still no override",
  rf2.seekCareAdvised === true &&
    rf2.seekCareItems.length === 2 &&
    rf2.seekCareItems.map((i: { key: string }) => i.key).sort().join(",") === "clearFluid,lossOfConsciousness" &&
    rf2.grade === rfBase.grade &&
    rf2.protocol.id === rfBase.protocol.id,
  rf2,
);
const rf3 = apiGrade({ metrics: allSame(5), triage: { consumerRedFlags: {} } });
check("no red flags set + low grade → seekCareAdvised false, empty items", rf3.seekCareAdvised === false && rf3.seekCareItems.length === 0);
// Professional triage still overrides even with advisory flags present.
const rf4 = apiGrade({
  metrics: allSame(5),
  triage: { locOver1Min: true, consumerRedFlags: { seizure: true } },
});
check(
  "professional triage overrides even when advisory red flags are set",
  rf4.triageTriggered === true && rf4.protocol.id === "emergency-referral" && rf4.seekCareAdvised === true,
  rf4,
);

/* ------------------------------------------------------------------ */
/* (e) validation — bad symptom values rejected                        */
/* ------------------------------------------------------------------ */

const badBodies: [string, Record<string, unknown>, string][] = [
  ["symptom 7 (out of range)", { symptoms: { headache: 7 } }, "INVALID_SYMPTOMS"],
  ["symptom −1 (out of range)", { symptoms: { headache: -1 } }, "INVALID_SYMPTOMS"],
  ["symptom 2.5 (non-integer)", { symptoms: { headache: 2.5 } }, "INVALID_SYMPTOMS"],
  ["symptom '3' (string)", { symptoms: { headache: "3" } }, "INVALID_SYMPTOMS"],
  ["unknown symptom key", { symptoms: { bogus: 3 } }, "INVALID_SYMPTOMS"],
  ["symptoms not an object", { symptoms: [1, 2, 3] }, "INVALID_SYMPTOMS"],
  ["no metrics and no symptoms", {}, "INVALID_BODY"],
];
for (const [label, body, code] of badBodies) {
  const r = gradeFromJson(body);
  check(
    `rejected: ${label} → 400 ${code}`,
    !r.ok && r.status === 400 && r.body.error.code === code,
    r.ok ? undefined : r.body.error,
  );
}

const badRedFlag = gradeFromJson({ metrics: allSame(50), triage: { consumerRedFlags: { bogus: true } } });
check(
  "rejected: unknown consumer red-flag key → 400 INVALID_TRIAGE",
  !badRedFlag.ok && badRedFlag.status === 400 && badRedFlag.body.error.code === "INVALID_TRIAGE",
  badRedFlag.ok ? undefined : badRedFlag.body.error,
);

const badFindings: [string, Record<string, unknown>, string][] = [
  ["unknown finding key", { metrics: allSame(50), findings: { bogus: true } }, "INVALID_FINDINGS"],
  [
    "unknown severeVisualFindings key",
    { metrics: allSame(50), findings: { severeVisualFindings: ["bogus"] } },
    "INVALID_FINDINGS",
  ],
  [
    "severeVisualFindings not an array",
    { metrics: allSame(50), findings: { severeVisualFindings: "doubleVisionNear" } },
    "INVALID_FINDINGS",
  ],
  [
    "pupilsUnequalOrAbsent not boolean-able",
    { metrics: allSame(50), findings: { pupilsUnequalOrAbsent: "maybe" } },
    "INVALID_FINDINGS",
  ],
  [
    "triage.pupilsUnequalOrAbsent not boolean-able",
    { metrics: allSame(50), triage: { pupilsUnequalOrAbsent: "maybe" } },
    "INVALID_TRIAGE",
  ],
];
for (const [label, body, code] of badFindings) {
  const r = gradeFromJson(body);
  check(
    `rejected: ${label} → 400 ${code}`,
    !r.ok && r.status === 400 && r.body.error.code === code,
    r.ok ? undefined : r.body.error,
  );
}

/* ------------------------------------------------------------------ */
/* (f) item 12 — ONE shared band constant, served everywhere           */
/* ------------------------------------------------------------------ */

const cfg = engineData();
check(
  "item 12: GRADE_BANDS is the single source (Grade 1 ≤33 / Grade 2 34–67 / Grade 3 ≥68)",
  GRADE_BANDS.map((b) => b.grade).join("-") === "1-2-3" &&
    GRADE_BANDS[0].maxComposite === 33 &&
    GRADE_BANDS[1].minComposite === 34 &&
    GRADE_BANDS[1].maxComposite === 67 &&
    GRADE_BANDS[2].minComposite === 68 &&
    GRADE_SCHEME.map((g) => g.range).join(" | ") === "composite ≤ 33 | composite 34–67 | composite ≥ 68",
  GRADE_BANDS,
);
check(
  "item 12: GET /api/engine bands derive from GRADE_BANDS (ranges + endpoints)",
  cfg.bands.length === 3 &&
    cfg.bands.every(
      (b, i) =>
        b.range === GRADE_BANDS[i].range &&
        b.minComposite === GRADE_BANDS[i].minComposite &&
        b.maxComposite === GRADE_BANDS[i].maxComposite,
    ) &&
    cfg.thresholds.composite.grade1MaxScore === 34 &&
    cfg.thresholds.composite.grade2MaxScore === 68 &&
    cfg.thresholds.composite.grade1MaxComposite === 33 &&
    cfg.thresholds.composite.grade2MaxComposite === 67 &&
    cfg.thresholds.composite.grade3MinComposite === 68,
  cfg.thresholds.composite,
);
check(
  "version stays v2.0-pending-validation + schemaHash is recomputed (overrides block included)",
  cfg.version === "v2.0-pending-validation" &&
    /^[0-9a-f]{8}$/.test(cfg.schemaHash) &&
    cfg.overrides.rules.length === 4 &&
    cfg.noSymptoms.label === NO_SYMPTOMS_LABEL,
  { version: cfg.version, schemaHash: cfg.schemaHash },
);

/* ------------------------------------------------------------------ */
/* (g) items 3 + 14 — hard overrides are enforced and explained       */
/* ------------------------------------------------------------------ */

// (3a) Unequal or absent pupils ALONE must never be "Grade 1 · Mild".
const pupilOnly = apiGrade({
  metrics: { pupillary: 18, saccade: 0, pursuit: 0, convergence: 0 },
  findings: { pupilsUnequalOrAbsent: true },
});
check(
  "item 3: pupils unequal/absent alone → emergency pathway + Grade 3 + explanation",
  pupilOnly.grade === 3 &&
    pupilOnly.triageTriggered === false &&
    pupilOnly.protocol.id === "emergency-referral" &&
    pupilOnly.protocolBasis === "pupil-abnormality-override" &&
    pupilOnly.overrideApplied === true &&
    pupilOnly.override?.rule === "pupil-abnormality" &&
    pupilOnly.override?.effect === "emergency-pathway" &&
    pupilOnly.override?.minGrade === 3 &&
    pupilOnly.noSameDayReturnPlay === true &&
    pupilOnly.gradeInformationalOnly === true &&
    typeof pupilOnly.override?.reason === "string" &&
    (pupilOnly.override?.reason ?? "").includes("unequal or absent"),
  pupilOnly,
);
const pupilAlias = apiGrade({ metrics: allSame(19), triage: { pupilsUnequalOrAbsent: true } });
check(
  "item 3: triage.pupilsUnequalOrAbsent alias behaves identically",
  pupilAlias.grade === 3 && pupilAlias.override?.rule === "pupil-abnormality",
  pupilAlias,
);

// (3b) A Severe VISUAL finding (symptom checklist) → Grade 2 minimum + no same-day RTP.
const severeVisualSymptom = apiGrade({
  metrics: allSame(0),
  symptoms: { blurredVision: 5 },
});
check(
  "item 3: blurred vision rated Severe (5/6) alone → Grade 2 minimum + no same-day return + explanation",
  severeVisualSymptom.grade === 2 &&
    severeVisualSymptom.protocol.id === "removal-serial" &&
    severeVisualSymptom.overrideApplied === true &&
    severeVisualSymptom.override?.rule === "severe-visual-finding" &&
    severeVisualSymptom.override?.minGrade === 2 &&
    severeVisualSymptom.noSameDayReturnPlay === true &&
    severeVisualSymptom.override?.source === "symptom-checklist" &&
    (severeVisualSymptom.override?.finding ?? "").includes("Blurred vision") &&
    (severeVisualSymptom.override?.finding ?? "").includes("5/6"),
  severeVisualSymptom,
);

// (3c) A Severe reported visual finding outside the checklist (severe near-double vision).
const severeVisualReported = apiGrade({
  metrics: { pupillary: 0, saccade: 0, pursuit: 0, convergence: 40 }, // ≈8/100 composite without the rule
  findings: { severeVisualFindings: ["doubleVisionNear"] },
});
check(
  "item 3: severe near-double-vision finding alone (composite 8) → Grade 2 minimum + reason names the rule",
  severeVisualReported.composite === 8 &&
    severeVisualReported.grade === 2 &&
    severeVisualReported.override?.rule === "severe-visual-finding" &&
    severeVisualReported.override?.source === "reported-sign" &&
    (severeVisualReported.override?.reason ?? "").includes("no same-day return to play") &&
    severeVisualReported.noSameDayReturnPlay === true,
  severeVisualReported,
);

// (3d) Triage keeps priority over every other override.
const triageFirst = apiGrade({
  metrics: allSame(0),
  triage: { locOver1Min: true },
  findings: { pupilsUnequalOrAbsent: true, severeVisualFindings: ["photophobia"] },
});
check(
  "item 3: a genuine triage trigger still outranks the added overrides",
  triageFirst.triageTriggered === true &&
    triageFirst.gradeInformationalOnly === true &&
    triageFirst.protocolBasis === "emergency-triage-override" &&
    triageFirst.override !== null &&
    triageFirst.override.rule === "emergency-triage" &&
    triageFirst.overrides.map((o: { rule: string }) => o.rule).join(",") ===
      "emergency-triage,pupil-abnormality,severe-visual-finding" &&
    triageFirst.protocol.title.includes("EMERGENCY TRIAGE"),
  triageFirst.overrides.map((o: { rule: string }) => o.rule),
);

// (6) seek care advised tracks the grade/overrides, not just the red flags.
check(
  "item 6: seekCareAdvised true for Grade 3 and Grade 2 results with no red flags",
  apiGrade({ metrics: allSame(100) }).seekCareAdvised === true &&
    apiGrade({ metrics: allSame(100) }).seekCareReason !== null &&
    apiGrade({ metrics: allSame(45) }).seekCareAdvised === true &&
    apiGrade({ metrics: allSame(5) }).seekCareAdvised === false,
  { g3: apiGrade({ metrics: allSame(100) }).seekCareAdvised, g2: apiGrade({ metrics: allSame(45) }).seekCareAdvised, g1: apiGrade({ metrics: allSame(5) }).seekCareAdvised },
);

/* ------------------------------------------------------------------ */

console.log(`\nengine drift check (merged v2): ${comparisons} comparisons, ${mismatches} mismatches`);
if (mismatches > 0) process.exit(1);
console.log("ALL ASSERTIONS PASSED");