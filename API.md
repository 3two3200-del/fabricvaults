# OcuCognitive Engine API

Versioned JSON API that exposes SafeNoggin's **merged** grading engine to
external consumers (currently the Bolt-hosted concussion screening app at
https://neurocheckpro.bolt.host, plus the live consumer self-screen at `/screen`).

**Engine version: `v2.0-pending-validation`** (Option 3 merge, phase 1 — engine +
API only; no consumer UI changes in this phase).

**Single source of truth — no engine drift.** Both endpoints are wired to the
same pure engine modules the live site's `/assess` flow runs:
`src/lib/concussion.ts` (optical engine: thresholds, weights, bands, protocols,
professional triage, disclaimers) and `src/lib/mergedEngine.ts` (NeuroCheck
Pro's 22-item symptom checklist, the 40/60 blend, and the advisory consumer red
flags). Every value served here — thresholds, weights, blend, symptom schema,
bands, triage rules, disclaimers, version, and the grade result itself — is
derived at request time from those modules' exports; nothing is hardcoded or
re-implemented in the API layer.

## Base URL

- Published site: `https://dfbd01f9a07b47e6a441740c35288364.ctonew.app`
- Local: `http://localhost:3000`

## Endpoints

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/engine` | GET | Engine configuration: version, schema hash, thresholds, weights, blend, symptom schema, consumer red flags, grade→protocol bands, triage rules, disclaimers. |
| `/api/engine/grade` | POST | Grade optical metrics and/or symptom ratings (+ optional triage flags) with the live merged engine. |
| `/api/engine`, `/api/engine/grade` | OPTIONS | CORS preflight (see CORS below). |

### How the API is served

This site uses TanStack Start 1.168 (RSC build), which has no file-based API
route mechanism (`createAPIFileRoute` is not part of this build). The API is
therefore dispatched by the Bun server wrapper (`serve.ts`, the process that
owns port 3000) **and** by the Vercel function entry (`vercel-entry.ts`) to a
framework-free handler module (`src/lib/api/engineApi.ts`) **before**
static/SSR handling. The route modules under `src/routes/api/` document each
endpoint and re-export the shared handler for any future framework wiring.

---

## GET /api/engine

Returns the engine configuration. All scalar values come straight from
`src/lib/concussion.ts` / `src/lib/mergedEngine.ts` constants.

### Response `200` — `application/json`

```json
{
  "engine": "ocucognitive-engine",
  "version": "v2.0-pending-validation",
  "schemaHash": "<fnv1a over {engine, version, thresholds, weights, blend, symptoms, bands, overrides, triage, disclaimers}>",
  "thresholds": {
    "composite": {
      "grade1MaxComposite": 33,
      "grade2MaxComposite": 67,
      "grade3MinComposite": 68,
      "grade1MaxScore": 34,
      "grade2MaxScore": 68,
      "bandRanges": ["composite ≤ 33", "composite 34–67", "composite ≥ 68"]
    },
    "singleMetricEscalators": { "minGrade2": 80, "minGrade3": 93 }
  },
  "overrides": {
    "order": ["emergency-triage", "pupil-abnormality", "severe-visual-finding", "single-metric-escalator"],
    "rules": [
      { "rule": "emergency-triage", "condition": "any EMERGENCY_CRITERIA flag", "effect": "emergency-pathway (overrides grade and protocol)", "noSameDayReturnPlay": true, "requestFields": ["triage"] },
      { "rule": "pupil-abnormality", "condition": "pupils unequal or absent", "effect": "emergency-pathway + minimum Grade 3", "minGrade": 3, "noSameDayReturnPlay": true, "requestFields": ["findings.pupilsUnequalOrAbsent", "triage.pupilsUnequalOrAbsent"], "protocol": "<PUPIL_OVERRIDE_PROTOCOL>" },
      { "rule": "severe-visual-finding", "condition": "any visual finding rated Severe", "effect": "minimum Grade 2 + no same-day return to play", "minGrade": 2, "noSameDayReturnPlay": true, "requestFields": ["symptoms", "findings.severeVisualFindings"] },
      { "rule": "single-metric-escalator", "condition": "any optical metric ≥ 80 (≥ 93 forces Grade 3)", "effect": "minimum grade raised", "minGrade": 2, "noSameDayReturnPlay": true, "requestFields": ["metrics"] }
    ],
    "severeVisual": {
      "symptomItems": [{ "key": "blurredVision", "label": "Blurred vision" }, { "key": "lightSensitivity", "label": "Sensitivity to light" }],
      "severeRatingMin": 5,
      "reportedFindingKeys": [
        { "key": "doubleVisionNear", "label": "Near double vision (reported Severe)" },
        { "key": "convergenceDifficulty", "label": "Convergence difficulty (reported Severe)" },
        { "key": "pursuitDifficulty", "label": "Difficulty tracking a moving target (reported Severe)" },
        { "key": "photophobia", "label": "Light sensitivity / photophobia (reported Severe)" }
      ]
    },
    "singleMetricEscalators": { "minGrade2": 80, "minGrade3": 93 },
    "responseFields": ["override", "overrideApplied", "overrides", "noSameDayReturnPlay", "gradeInformationalOnly", "protocolBasis", "outcome", "outcomeLabel", "outcomeDetail"]
  },
  "noSymptoms": {
    "responseField": "noSymptoms",
    "label": "No symptoms reported",
    "advice": "<monitoring + re-check advice shown with the no-symptoms outcome>"
  },
  "weights": { "pupillary": 0.3, "saccade": 0.25, "pursuit": 0.25, "convergence": 0.2, "total": 1 },
  "blend": {
    "weights": { "symptoms": 0.4, "optical": 0.6 },
    "formula": "combined = 0.4 × symptomIndex + 0.6 × opticalComposite (both blocks present)",
    "fallbacks": {
      "metricsOnly": "combined = opticalComposite (identical to the v1 engine)",
      "symptomsOnly": "combined = symptomIndex (symptom-only basis)"
    }
  },
  "symptoms": {
    "prompt": "Rate each symptom from 0 (none) to 6 (severe) based on how you feel right now.",
    "scale": { "min": 0, "max": 6, "legend": "None 0 / Mild 1–2 / Moderate 3–4 / Severe 5–6" },
    "mapping": "value / 6 × 100, rounded to nearest integer (0,17,33,50,67,83,100)",
    "index": "mean of answered items (unanswered excluded); absent when no items answered",
    "items": [
      { "key": "headache", "label": "Headache" },
      { "key": "pressure", "label": "Pressure in head" },
      { "key": "neckPain", "label": "Neck pain" },
      { "key": "nausea", "label": "Nausea or vomiting" },
      { "key": "dizziness", "label": "Dizziness" },
      { "key": "blurredVision", "label": "Blurred vision" },
      { "key": "balance", "label": "Balance problems" },
      { "key": "lightSensitivity", "label": "Sensitivity to light" },
      { "key": "noiseSensitivity", "label": "Sensitivity to noise" },
      { "key": "slowedDown", "label": "Feeling slowed down" },
      { "key": "inAFog", "label": "Feeling in a fog" },
      { "key": "dontFeelRight", "label": "Don't feel right" },
      { "key": "concentrating", "label": "Difficulty concentrating" },
      { "key": "remembering", "label": "Difficulty remembering" },
      { "key": "fatigue", "label": "Fatigue" },
      { "key": "confusion", "label": "Confusion" },
      { "key": "drowsiness", "label": "Drowsiness" },
      { "key": "fallingAsleep", "label": "Trouble falling asleep" },
      { "key": "emotional", "label": "More emotional" },
      { "key": "irritability", "label": "Irritability" },
      { "key": "sadness", "label": "Sadness" },
      { "key": "nervous", "label": "Nervous or anxious" }
    ]
  },
  "bands": [
    {
      "grade": 1, "label": "mild", "title": "Grade 1 · Mild", "range": "composite ≤ 33",
      "minComposite": 0, "maxComposite": 33,
      "protocol": { "id": "sideline-continuation", "title": "Sideline continuation with monitoring",
                    "summary": "...", "steps": ["..."] }
    }
  ],
  "triage": {
    "overridesGradeAndProtocol": true,
    "criteria": [
      { "key": "locOver1Min", "label": "Loss of consciousness > 1 minute" },
      { "key": "gcsUnder13", "label": "Glasgow Coma Scale < 13 (if GCS assessed)" },
      { "key": "worseningDiplopia", "label": "Worsening double vision" },
      { "key": "severeCervicalTenderness", "label": "Severe cervical (neck) tenderness" }
    ],
    "overrideProtocol": { "id": "emergency-referral", "title": "EMERGENCY TRIAGE REQUIRED — ...", "summary": "...", "steps": ["..."] },
    "consumerRedFlags": {
      "advisoryOnly": true,
      "neverOverridesGradeOrProtocol": true,
      "responseFields": ["seekCareAdvised", "seekCareItems"],
      "items": [
        { "key": "lossOfConsciousness", "label": "Loss of consciousness (even brief)" },
        { "key": "repeatedVomiting", "label": "Repeated vomiting or worsening headache" },
        { "key": "seizure", "label": "Seizure or convulsions" },
        { "key": "oneSideWeakness", "label": "Slurred speech, weakness, or numbness on one side" },
        { "key": "increasingConfusion", "label": "Increasing confusion or agitation" },
        { "key": "clearFluid", "label": "Clear fluid from nose or ears" }
      ]
    }
  },
  "disclaimers": {
    "headline": "Decision support · not a diagnosis.",
    "intendedUsers": "For licensed athletic trainers and team physicians.",
    "body": "...", "heuristicsWarning": "...", "emergencyOverride": "...", "notClearance": "..."
  }
}
```

### Version & schemaHash semantics

- `version` — the engine definition version (`ENGINE_VERSION` in
  `src/lib/concussion.ts`). Bump it whenever the grading configuration changes.
  `v2.0-pending-validation` marks the merged engine (symptom + optical) as
  pending validation.
- `schemaHash` — deterministic FNV-1a (32-bit, hex) over the stable JSON of
  `{engine, version, thresholds, weights, blend, symptoms, bands, overrides, triage,
  disclaimers}`. Same config ⇒ same hash, always (no timestamps in the input).
  Clients can cache engine data and re-fetch only when the hash changes. The
  grade endpoint also returns the current hash so a consumer can detect that
  its cached config is stale relative to the grading it just received.

### Effective composite bands (important)

The live engine uses integer cutoffs derived from the ONE shared band constant
(`GRADE_BANDS` in `src/lib/concussion.ts`, re-exported by `mergedEngine.ts`;
optical path `computeGrade()`, blended/symptom path `gradeFromCompositeScore()`
— the same bands):

- composite **≤ 33** → Grade 1
- composite **34–67** → Grade 2 (widened by one point so an all-Moderate
  symptom profile, every item rated 4 → 67, lands in Grade 2 rather than on the
  Grade 3 boundary)
- composite **≥ 68** → Grade 3

The home page renders exactly these numbers from the same constant — no surface
hardcodes a cutoff.

Single-metric escalators apply on **optical metrics** (owner-ratified: they stay
optical rules): any metric ≥ 80 forces at least Grade 2; any metric ≥ 93 forces
Grade 3 — even when the combined index alone would be lower.

### Hard overrides (evaluated after triage, before the grade result)

| Rule | Condition | Effect |
|---|---|---|
| `emergency-triage` | any of the four `triage` criteria | emergency protocol replaces grade + protocol (unchanged; highest priority) |
| `pupil-abnormality` | `findings.pupilsUnequalOrAbsent` (or the `triage.pupilsUnequalOrAbsent` alias) | **emergency pathway + minimum Grade 3** — do not continue testing; `PUPIL_OVERRIDE_PROTOCOL` (protocol id `emergency-referral`) |
| `severe-visual-finding` | a visual checklist item (`blurredVision`, `lightSensitivity`) rated ≥ 5, or a `findings.severeVisualFindings` key | **minimum Grade 2 + `noSameDayReturnPlay: true`** |
| `single-metric-escalator` | any optical metric ≥ 80 (≥ 93 → Grade 3) | minimum grade raised |

Every applied rule is explained in the response's `overrides` array (which
finding, where it came from, what it did, and why), with the highest-priority
one repeated as `override`; `overrideApplied` is the boolean summary. The four
triage criteria themselves are unchanged and keep priority over all of the
above.

---

## POST /api/engine/grade

Runs the exact merged pipeline the product surfaces share
(`runMergedAssessment()` in `src/lib/mergedEngine.ts`, which reuses
`computeGrade()`/`runAssessment()` from `src/lib/concussion.ts` for the optical
path): professional emergency-triage check first (always overrides), then the
combined index → Grade 1/2/3 + protocol.

### Request — `application/json`

```json
{
  "metrics": { "pupillary": 90, "saccade": 90, "pursuit": 90, "convergence": 90 },
  "symptoms": { "headache": 4, "pressure": 2, "dizziness": 5 },
  "triage": {
    "locOver1Min": false, "gcsUnder13": false, "worseningDiplopia": false, "severeCervicalTenderness": false,
    "consumerRedFlags": { "lossOfConsciousness": false, "repeatedVomiting": false, "seizure": false, "oneSideWeakness": false, "increasingConfusion": false, "clearFluid": false }
  }
}
```

- `metrics` — **optional**. When present, all four keys are required, each a
  number 0–100 (abnormality scale). Values are **clamped** to 0–100
  (150 → 100, −5 → 0).
- `symptoms` — **optional**. Object of `{ [itemKey]: 0–6 }` ratings; **partial
  answers allowed** (unanswered items are excluded from the index mean).
  Values must be **integers 0–6** (the NCP button scale) — out-of-range,
  non-integer, or unknown keys are **rejected with 400** (never clamped).
  An empty object `{}` counts as absent.
- `triage` — **optional** object:
  - professional criteria (default `false` when absent), boolean-ized:
    `true/false`, `"true"/"false"`, `1/0`, `"yes"/"no"` (case-insensitive).
    These **always override** grade and protocol when any is `true`
    (unchanged v1 behavior).
  - `triage.consumerRedFlags` — **optional** object of the 6 advisory consumer
    flags (same boolean-izing). **Advisory only**: they set
    `seekCareAdvised`/`seekCareItems` and never change grade or protocol.
  - `triage.pupilsUnequalOrAbsent` — **optional** boolean alias of the
    `findings` sign below (accepted because callers treat it as a triage-level
    finding). It is NOT one of the four professional criteria.
- `findings` — **optional** object of hard-override signs the 0–100 metric
  scales cannot express:
  - `findings.pupilsUnequalOrAbsent` — boolean. **Emergency pathway + minimum
    Grade 3** (unequal/absent pupils is a maximal pupil finding and must never
    average down to a mild grade).
  - `findings.severeVisualFindings` — array of keys for visual findings rated
    Severe outside the checklist (the manual self-report's items):
    `doubleVisionNear`, `convergenceDifficulty`, `pursuitDifficulty`,
    `photophobia`. **Minimum Grade 2 + no same-day return to play.**
    Unknown keys are rejected `400 INVALID_FINDINGS`.
- **At least one of `metrics` / `symptoms` is required** — a body with neither
  is `400 INVALID_BODY`.

### Evidence combinations (owner-ratified scale mapping)

| `metrics` | `symptoms` | `basis` | combined index (`composite`) |
|---|---|---|---|
| present | absent | `"optical"` | optical composite — **bit-identical to v1** |
| absent | present | `"symptom"` | symptom index alone |
| present | present | `"blended"` | `0.40 × symptomIndex + 0.60 × opticalComposite` |

Symptom math: each rating maps `value/6*100` rounded (0→0, 1→17, 2→33, 3→50,
4→67, 5→83, 6→100); `symptomIndex` = mean of **answered** items (unanswered
excluded, rounded to one decimal); no answered items ⇒ the symptom block is
absent. Grade bands and optical single-metric escalators apply in every basis
(escalators only when optical metrics are present).

### Response `200` — `application/json`

```json
{
  "ok": true,
  "engine": "ocucognitive-engine",
  "version": "v2.0-pending-validation",
  "schemaHash": "<current>",
  "composite": 90,
  "basis": "blended",
  "grade": 3,
  "gradeLabel": "severe",
  "gradeTitle": "Grade 3 · Severe",
  "gradeInformationalOnly": false,
  "triageTriggered": false,
  "triggeredItems": [],
  "overrideApplied": false,
  "override": null,
  "overrides": [],
  "noSameDayReturnPlay": true,
  "noSymptoms": false,
  "outcome": "graded",
  "outcomeLabel": "Grade 3 · Severe",
  "outcomeDetail": null,
  "seekCareAdvised": true,
  "seekCareReason": "grade 3 (severe) estimate",
  "seekCareItems": [],
  "opticalComposite": 92,
  "symptomIndex": 41.7,
  "protocolBasis": "grade",
  "protocol": { "id": "emergency-referral", "title": "Emergency evaluation recommended", "summary": "...", "steps": ["..."] },
  "metrics": [
    { "name": "pupillary", "label": "Pupillary response heuristic", "value": 90, "weight": 0.3, "contribution": 27, "confidence": "high" }
  ]
}
```

- `composite` — the **combined 0–100 index** for the request's evidence
  combination (see table above). For a metrics-only request this is exactly the
  v1 optical composite. `basis` names which combination produced it:
  `"optical" | "symptom" | "blended"`.
- `opticalComposite` — present **only when `metrics` were supplied**; the
  optical sub-score behind a blended composite (informational; the per-metric
  breakdown is in `metrics[]`). Omitted for symptoms-only requests.
- `symptomIndex` — present **only when at least one symptom was answered**;
  mean of answered items on the 0–100 mapping. Omitted for metrics-only
  requests. (So a v1 consumer's response gains only additive fields:
  `basis`, `seekCareAdvised`, `seekCareReason`, `seekCareItems`, `overrides`,
  `overrideApplied`, `noSameDayReturnPlay`, `noSymptoms`, `outcome`.)
- `grade` / `gradeLabel` / `gradeTitle` — the engine's grade estimate, on the
  unchanged bands, identical to what `/assess` computes for optical inputs.
- `triageTriggered` + `triggeredItems` — whether a **professional** criterion is
  present and which ones (labels from the engine module).
- `overrideApplied` + `override` + `overrides` — the structured explanation of
  every hard-override rule that fired (see the hard-overrides table above):
  `overrides` is ordered highest priority first (`emergency-triage` →
  `pupil-abnormality` → `severe-visual-finding` → `single-metric-escalator`),
  each entry carrying `rule`, `finding`, `source`, `effect`, `minGrade` (when it
  sets a minimum), `noSameDayReturnPlay` and a sentence-long `reason`;
  `override` repeats the top entry (or `null`); `overrideApplied` is the
  boolean summary. This is what makes a forced grade explainable on the results
  surface (nothing is "silently" overridden).
- `noSameDayReturnPlay` — `true` whenever the result supports no same-day return
  to play (any override, or Grade 2/3).
- `noSymptoms` — `true` when the `symptoms` block was submitted and **every
  answered item was 0**. Combined with a Grade 1 result this produces the
  distinct outcome below instead of a "Grade 1 · Mild" headline.
- `outcome` / `outcomeLabel` / `outcomeDetail` — the operative outcome marker
  for the UI: `"graded"` (label = the grade title), `"no-symptoms-reported"`
  (label `"No symptoms reported"`, `outcomeDetail` = the monitoring / re-check
  advice) or `"emergency-override"`. When the outcome is not `"graded"` the
  grade is informational.
- `seekCareAdvised` + `seekCareReason` + `seekCareItems` — whether medical care
  is advised **for this result**: `true` when an emergency override is active,
  when the grade is 2+, or when any advisory consumer red flag was set (the
  flagged `{key,label}` items are listed in `seekCareItems`). `seekCareReason`
  spells out why. The red flags alone still never change grade or protocol.
- `protocolBasis` — which mechanism produced the operative protocol:
  `"grade"`, `"emergency-triage-override"` (a professional criterion fired), or
  `"pupil-abnormality-override"` (unequal/absent pupils). `protocol` is the
  operative next-step protocol, exactly like the live UI.
- `gradeInformationalOnly` — `true` when an override (or the no-symptoms
  outcome) is the actionable output: the grade is still computed "for the
  record" (same as the engine) but the override protocol/outcome leads.
- `metrics[]` — per-optical-metric detail (input value, canonical weight,
  weighted contribution to the **optical composite**). **Empty array** for
  symptoms-only requests.

### Error responses — `400`

```json
{ "ok": false, "error": { "code": "INVALID_SYMPTOMS", "message": "One or more symptom ratings are invalid.", "fields": ["symptoms.headache: expected an integer 0–6, got 7"] } }
```

Codes: `INVALID_JSON` (unparseable body), `INVALID_BODY` (not an object, or
neither `metrics` nor `symptoms` present), `INVALID_METRICS`, `INVALID_SYMPTOMS`
(bad/unknown/out-of-range ratings), `INVALID_TRIAGE` (bad professional flag or
bad/unknown consumer red flag). Unknown paths/methods → JSON `404`.

### Example requests

```bash
# v1-equivalent: metrics + triage only (returns the exact v1 grade/composite/protocol)
curl -s -X POST https://dfbd01f9a07b47e6a441740c35288364.ctonew.app/api/engine/grade \
  -H 'content-type: application/json' \
  -d '{"metrics":{"pupillary":90,"saccade":90,"pursuit":90,"convergence":90},"triage":{"worseningDiplopia":false}}'

# blended: metrics + symptoms → basis "blended", 40/60 combined index
curl -s -X POST https://dfbd01f9a07b47e6a441740c35288364.ctonew.app/api/engine/grade \
  -H 'content-type: application/json' \
  -d '{"metrics":{"pupillary":90,"saccade":90,"pursuit":90,"convergence":90},"symptoms":{"headache":6,"dizziness":6}}'

# symptoms-only → basis "symptom"
curl -s -X POST https://dfbd01f9a07b47e6a441740c35288364.ctonew.app/api/engine/grade \
  -H 'content-type: application/json' \
  -d '{"symptoms":{"headache":6,"dizziness":6,"nausea":4}}'

# consumer red flags (advisory): seekCareAdvised true, grade/protocol unchanged
curl -s -X POST https://dfbd01f9a07b47e6a441740c35288364.ctonew.app/api/engine/grade \
  -H 'content-type: application/json' \
  -d '{"metrics":{"pupillary":30,"saccade":30,"pursuit":30,"convergence":30},"triage":{"consumerRedFlags":{"seizure":true}}}'

# bad symptom value → 400 INVALID_SYMPTOMS
curl -s -X POST https://dfbd01f9a07b47e6a441740c35288364.ctonew.app/api/engine/grade \
  -H 'content-type: application/json' \
  -d '{"symptoms":{"headache":7}}'
```

---

## CORS

Cross-origin reads are allowed for **exactly one consumer**:
`https://neurocheckpro.bolt.host`. Same-origin requests (the site itself) and
Origin-less requests (curl, server-to-server) need no CORS headers and are
served as usual.

- Allowed origin responses carry:
  `Access-Control-Allow-Origin: https://neurocheckpro.bolt.host` +
  `Vary: Origin`.
- OPTIONS preflight (for the allowlisted origin) → `204` with
  `Access-Control-Allow-Methods: GET, POST, OPTIONS`,
  `Access-Control-Allow-Headers: Content-Type, Accept`,
  `Access-Control-Max-Age: 86400`.
- Any other origin: the API still responds (data is public) but without CORS
  headers, so browsers block scripts from reading it. The allowlist is a
  single `Set` in `src/lib/api/engineApi.ts` (`API_ALLOWED_ORIGINS`).

## Files

| File | Role |
|---|---|
| `src/lib/concussion.ts` | **Optical engine** (single source of truth for optical grading, triage, bands, protocols). `ENGINE_VERSION` now `v2.0-pending-validation`; grading behavior unchanged. |
| `src/lib/mergedEngine.ts` | **Merged engine** (phase 1): exact 22 symptom items + 0–6 scale, `symptomIndex()`, 40/60 `blendComposite()`, 6 advisory consumer red flags, `runMergedAssessment()`. Imports all grading constants from `concussion.ts`. |
| `src/lib/api/engineApi.ts` | Framework-free API implementation: merged config payload, grading wrapper, validation (`INVALID_SYMPTOMS` etc.), CORS, dispatch. |
| `src/routes/api/engine.ts` | Route module for `GET /api/engine` (docs + handler re-export). |
| `src/routes/api/engine/grade.ts` | Route module for `POST /api/engine/grade` (docs + handler re-export). |
| `serve.ts` | Dispatches `/api/engine` and `/api/engine/grade` to `engineApiFetch` before static/SSR handling. |
| `scripts/engine-drift-check.ts` | Drift check: 200+ old-contract parity cases vs `runAssessment()`, symptom/blend boundary math, advisory red-flag semantics, validation rejection. |

## Backward compatibility

- A v1 request (`{ metrics, triage? }`, no `symptoms`) produces the **exact
  same** `composite`, `grade`, `gradeLabel`, `gradeTitle`, `gradeInformationalOnly`,
  `triageTriggered`, `triggeredItems`, `protocolBasis`, `protocol`, and
  `metrics[]` as v1. The response additionally carries `basis: "optical"`,
  `seekCareAdvised: false` (Grade 1 only — item 6 makes it track the grade), `seekCareItems: []`, and `opticalComposite`
  (additive fields only; the v1 fields are byte-identical), and omits
  `symptomIndex` (only present when symptoms were supplied). The drift check
  (`bun scripts/engine-drift-check.ts`) asserts parity continuously.

## Positioning guardrails

The API serves decision-support data for licensed athletic trainers and team
physicians. It does **not** diagnose, clear anyone to play, or direct medical
care; professional emergency-triage criteria always override the grade and
protocol; consumer red flags are advisory prompts that never override; all
optical values are uncalibrated heuristics pending validation. These statements
are carried in the `disclaimers` block of every GET response. Privacy wording
changes (NCP's "no server" claims) are deferred to phase 2; the API itself is
stateless (no persistence).