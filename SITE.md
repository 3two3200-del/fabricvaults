# SafeNoggin — Serving & shipping notes

SafeNoggin is a [TanStack Start](https://tanstack.com/start) app
(React + Vite + Tailwind), served on **port 3000** as the single public
surface.

## Live surfaces
- `/` — landing page explaining the product (optical modality, grading,
  protocols, guardrails) with a CTA to start an assessment and a link to the
  consumer self-screen.
- `/assess` — 3-step assessment flow:
  1. Emergency-triage check (overrides everything)
  2. Optical assessment — webcam heuristics or manual self-report fallback
  3. Injury-grade estimate + next-step protocol + decision-support disclaimer
- `/screen` — consumer self-screen face (Option 3 merge, phase 2): NCP's 5-step
  flow (red-flag gate → 22-item symptom checklist → display-only cognitive
  battery → optional display-only eye & gaze → results). Scored client-side by
  the merged engine on a symptom-only basis (Grade 1/2/3 + symptom index 0–100).
  Self-screening only — not a medical device, not a diagnosis, not for
  return-to-play decisions. Red-flag gate stops the flow and shows a 911
  emergency screen (NCP's unreachable-overlay wiring bug is NOT replicated).
  Device-local by default; the results screen has an optional explicit-send
  control (plain-language consent → POST /api/engine/grade). No camera /
  getUserMedia in this route.
- `GET /api/engine`, `POST /api/engine/grade` (+ OPTIONS preflight) — versioned
  JSON API exposing the **merged grading engine** (Option 3, phase 1, engine +
  API only) to external consumers (e.g. the Bolt-hosted app at
  https://neurocheckpro.bolt.host) and to the `/screen` explicit-send control.
  Version `v2.0-pending-validation`. The API accepts optical metrics **and/or**
  NeuroCheck Pro's 22-item symptom checklist, blends them 40/60 onto one 0–100
  index, and never changes the v1 metrics-only behavior. Same engine modules as
  `/assess` and `/screen` (single source of truth). See `API.md`; dispatched by
  `serve.ts`.

## Layout
```
src/
  routes/
    __root.tsx     # HTML shell: <head>, fonts, global layout
    index.tsx      # landing page ("/")
    assess.tsx     # interactive 3-step assessment flow ("/assess")
    screen.tsx     # consumer self-screen flow ("/screen", phase 2 — 5 steps,
                   #   client-side merged-engine grading, explicit-send privacy)
  components/
    OpticalScanner.tsx     # webcam capture + 4-phase on-screen stimulus
    ManualOpticalForm.tsx  # manual fallback → same metrics
    ui.tsx                 # disclaimer, metric bars, chips, triage alert
  lib/
    concussion.ts          # PURE optical engine: triage, weights, thresholds,
                           #   protocols, manual mapping (documented)
    mergedEngine.ts        # PURE merged engine (phase 1): 22-item symptom
                           #   checklist (NCP Section A.2), 40/60 blend,
                           #   consumer red flags (A.3), runMergedAssessment
    opticalHeuristics.ts   # on-device webcam estimators (pure)
    archive/               # REMOVED neuro-ergonomics product & old engines —
                           #   NOT live, not built
  styles/app.css           # Tailwind entrypoint + base styles
```

## Serving and shipping
Run `bun run publish` from this directory to rebuild and restart the
production server on port 3000 (the script installs deps, builds, kills any
prior server, starts the new one and waits for it to answer). Server logs live
in `.run/`. Changes are not live until you publish.

The site is fully client-side — no database, no backend state, no uploads.
Webcam frames are analysed on-device and never leave the browser. The consumer
self-screen (`/screen`) computes grades on-device too; results are transmitted
to `POST /api/engine/grade` ONLY when the user explicitly confirms the optional
send (no automatic or background calls).

## Positioning guardrail
Decision support for licensed athletic trainers / team physicians — **not a
diagnosis**, not prescriptive medical direction. Emergency-triage criteria
always override any assessment. See `src/lib/README.md` for the engine,
thresholds, and protocol mapping.