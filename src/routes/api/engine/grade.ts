/**
 * POST /api/engine/grade — OcuCognitive Engine merged grading endpoint.
 *
 * Runs the exact merged grading pipeline the product surfaces share
 * (src/lib/mergedEngine.ts → runMergedAssessment(), which reuses
 * computeGrade()/runAssessment() from src/lib/concussion.ts for the optical
 * path): professional emergency-triage check first (always overrides), then
 * the combined index → Grade 1/2/3 + protocol. This endpoint is the single
 * source of truth for external consumers; it can never disagree with the live
 * site because it calls the same modules.
 *
 * Request (application/json):
 *   {
 *     "metrics":  { "pupillary": 0-100, "saccade": 0-100,     // optional; all
 *                   "pursuit": 0-100, "convergence": 0-100 }, //   4 required
 *     "symptoms": { "<itemKey>": 0-6, ... },                  // optional; partial OK
 *     "triage":   { "locOver1Min": bool, "gcsUnder13": bool, "worseningDiplopia": bool,
 *                   "severeCervicalTenderness": bool,         // optional; default false
 *                   "consumerRedFlags": { "seizure": bool, ... } } // optional; advisory
 *   }
 * At least one of `metrics`/`symptoms` is required. Metric values are clamped
 * to 0–100; symptom values must be integers 0–6 (rejected otherwise); triage
 * flags are boolean-ized (true/false, "true"/"false", 1/0, "yes"/"no"). Bad
 * input → 400 with a machine-readable error body (INVALID_METRICS,
 * INVALID_SYMPTOMS, INVALID_TRIAGE, INVALID_BODY, INVALID_JSON).
 *
 * Response (200, application/json):
 *   {
 *     ok, engine, version, schemaHash,
 *     composite,                    // combined 0–100 index (basis-dependent)
 *     basis,                        // "optical" | "symptom" | "blended"
 *     opticalComposite?,            // present when metrics supplied
 *     symptomIndex?,                // present when symptoms supplied
 *     grade, gradeLabel, gradeTitle, gradeInformationalOnly,
 *     triageTriggered, triggeredItems: string[],
 *     seekCareAdvised, seekCareItems: [{ key, label }],   // advisory only
 *     protocolBasis: "grade" | "emergency-triage-override",
 *     protocol: { id, title, summary, steps },
 *     metrics: [{ name, label, value, weight, contribution, confidence }]  // [] for symptoms-only
 *   }
 *
 * CORS: the header `Access-Control-Allow-Origin` is set only for
 * https://neurocheckpro.bolt.host. OPTIONS preflight is answered with the
 * allow-methods/headers/max-age set.
 *
 * This TanStack Start version (RSC build) has no file-based API-route
 * mechanism, so this module exports a plain fetch handler that serve.ts
 * dispatches to at /api/engine/grade. It intentionally exports no `Route`.
 */
import { engineApiFetch } from "../../../lib/api/engineApi";
export { engineApiFetch as handler };