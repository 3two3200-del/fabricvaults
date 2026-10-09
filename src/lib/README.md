# OcuCognitive Engine — Optical Assessment

Decision-support pipeline for sideline concussion & TBI assessment. **This is
NOT a diagnosis** — it produces estimates for licensed athletic trainers and
team physicians, and the emergency-triage criteria always override any output.

## Pipeline

```
STEP A  Emergency-triage check (checked FIRST, overrides everything)
STEP B  Optical assessment (webcam heuristics OR manual self-report)
STEP C  Injury-grade estimate + next-step protocol
```

## Modules

| File | Role |
|------|------|
| `concussion.ts` | **Pure optical grading engine.** Triage criteria, metric weights, grade thresholds, protocol text, manual mapping. No side effects, no framework imports. |
| `mergedEngine.ts` | **Pure merged engine (Option 3, phase 1).** NeuroCheck Pro's 22-item symptom checklist (0–6 → 0–100), symptom index (mean of answered items), 40/60 blend, hard overrides (pupil / severe-visual), the no-symptoms outcome, 6 advisory consumer red flags, `runMergedAssessment()`. Imports grading constants from `concussion.ts`. |
| `opticalHeuristics.ts` | **On-device webcam estimators.** Frame downsampling → pupil-contrast + motion-energy signals; 4-phase scan session; converts accumulators to the same 0–100 metric scale. |
| `components/OpticalScanner.tsx` | `getUserMedia` capture + on-screen stimulus (flash / jumping dot / smooth motion / inward motion), runs a 14 s session. Frames never leave the device. |
| `components/ManualOpticalForm.tsx` | Structured self-report (0–3 per field) mapped by `manualInputsToMetrics()` onto the same 4 metrics. Marked low-signal. |
| `components/ui.tsx` | Disclaimer, metric bars, chips, triage alert, step badges. |

## Optical metrics (0–100, 0 = expected, 100 = maximal deviation)

| Metric | Webcam signal | Manual mapping |
|--------|---------------|----------------|
| Pupillary (`PUP`) | pupil-region contrast response to brightness pulses | 100·(0.6·pupil + 0.4·photophobia)/3 |
| Saccade (`SAC`) | missed responses to target jumps | 100·(0.6·difficulty + 0.4·tolerance)/3 |
| Pursuit (`PUR`) | catch-up saccade rate while tracking | 100·difficulty/3 |
| Convergence (`CON`) | alignment effort during inward motion | 100·(0.6·convergence + 0.4·near-diplopia)/3 |

All four are **estimates/heuristics**, not calibrated clinical measurements.
The webcam mode self-declares `signalOk=false` and defers to the manual
fallback when motion and contrast signals are too weak.

## Grading thresholds (documented in `concussion.ts`)

- Composite = weighted sum of metrics, weights re-normalized over the metrics
  present: pupillary **0.30**, saccade **0.25**, pursuit **0.25**,
  convergence **0.20**.
- Grade 1 (mild): composite **≤ 33** and no single metric ≥ 80.
- Grade 2 (moderate): composite **34–67**, OR any single metric ≥ **80**
  (single-metric safety bump). (Widened by one point from 34–66: the 0–6 symptom
  scale maps "Moderate" to exactly 67, which used to sit on the Grade 3 boundary.)
- Grade 3 (severe): composite **≥ 68**, OR any single metric ≥ **93**.
- These cut-offs live in ONE place — `GRADE_BANDS` in `concussion.ts` — and every
  surface (engine, HTTP API, home page) renders them from there. Never hardcode a
  cut-off. See also `mergedEngine.ts` for the hard overrides (unequal/absent
  pupils → emergency + Grade 3; any Severe visual finding → Grade 2 minimum + no
  same-day return) and the "No symptoms reported" outcome.

## Protocol mapping

| Grade | Protocol |
|-------|----------|
| 1 · Mild | **Sideline continuation with monitoring** — licensed-staff decision under observation; repeat ~15 min; escalate on worsening. |
| 2 · Moderate | **Removal from activity + serial assessment** — out for the session, re-run at ~15–30 min; no same-day return based on this estimate. |
| 3 · Severe | **Emergency evaluation recommended** — escalate promptly, continuous observation. |

## Triage (override)

Any of {LOC > 1 min, GCS < 13, worsening diplopia, severe cervical tenderness}
→ `EMERGENCY TRIAGE REQUIRED — escalate to emergency evaluation now`,
regardless of optical metrics. The grade is still computed for the record but
is non-binding when the override is active.

## Route

- `/assess` — three-step flow (triage → optical → grade+protocol + disclaimer).
- `/` — landing explainer.
- The old `/session` neuro-ergonomics route and `neuroErgonomics.ts` engine
  have been **archived** under `src/lib/archive/` (not built, not part of the
  product).