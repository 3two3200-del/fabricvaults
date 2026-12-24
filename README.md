# SafeNoggin — Website

Sideline concussion & TBI decision-support platform (TanStack Start / React /
Vite / Tailwind, fully client-side, served on port 3000).

- `/` — landing page: the optical modality, the grading scheme, the next-step
  protocols, and the safety/decision-support guardrails, with CTA into the
  assessment.
- `/assess` — 3-step assessment flow:
  1. **Emergency-triage check** (LOC > 1 min, GCS < 13, worsening diplopia,
     severe cervical tenderness) — checked FIRST, overrides everything.
  2. **Optical assessment** — on-device webcam capture (getUserMedia) of four
     oculomotor heuristics (pupillary response, saccade/latency, smooth
     pursuit, convergence), with a structured manual self-report fallback that
     maps to the same metrics.
  3. **Grade + protocol** — weighted composite → injury-grade estimate
     (1 mild / 2 moderate / 3 severe) and the tied next-step protocol, with
     transparent metric drivers and the decision-support disclaimer.

**Decision support only — NOT a diagnosis.** Estimates for licensed athletic
trainers and team physicians; emergency-triage criteria always override every
assessment output. Webcam frames never leave the device.

Docs: `src/lib/README.md` (engine, thresholds, protocol mapping), `SITE.md`
(serving). How to ship: from this directory, `bun run publish`.

The prior neuro-ergonomics product (NeuroPulse AI) has been removed from the
site; its route and engine are archived under `src/lib/archive/` and are not
built.