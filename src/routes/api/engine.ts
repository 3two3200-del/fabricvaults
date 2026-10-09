/**
 * GET /api/engine — OcuCognitive Engine data API.
 *
 * Serves the versioned, hashed engine configuration of the MERGED engine
 * (v2.0-pending-validation): thresholds, metric weights, the 40/60 blend
 * (symptoms/optical), the 22-item NeuroCheck Pro symptom schema, the 6
 * advisory consumer red flags, grade→protocol bands, triage rules, and
 * disclaimers. EVERY value is derived at request time from the same pure
 * modules the live /assess client uses (src/lib/concussion.ts +
 * src/lib/mergedEngine.ts) — this API is the single source of truth for
 * external consumers and can never drift from the live site grading logic.
 *
 * Response (200, application/json):
 *   {
 *     engine, version, schemaHash,
 *     thresholds: { composite: { grade1MaxComposite, grade2MaxComposite,
 *                                grade3MinComposite, grade1MaxScore,
 *                                grade2MaxScore, bandRanges },
 *                   singleMetricEscalators: { minGrade2, minGrade3 } },
 *     weights:   { pupillary, saccade, pursuit, convergence, total },
 *     blend:     { weights: { symptoms: 0.4, optical: 0.6 }, formula, fallbacks },
 *     symptoms:  { prompt, scale, mapping, index, items: [{key,label}] ×22 },
 *     bands:     [{ grade, label, title, range, protocol }],
 *     triage:    { overridesGradeAndProtocol, criteria: [{key,label}],
 *                  overrideProtocol, consumerRedFlags: { advisoryOnly, items: [{key,label}] ×6 } },
 *     disclaimers: { headline, intendedUsers, body, heuristicsWarning,
 *                    emergencyOverride, notClearance }
 *   }
 *
 * CORS: the header `Access-Control-Allow-Origin` is set only for
 * https://neurocheckpro.bolt.host (the Bolt-hosted consumer). Same-origin and
 * Origin-less requests are served without it. OPTIONS preflight is answered
 * with the allow-methods/headers/max-age set.
 *
 * This TanStack Start version (RSC build) has no file-based API-route
 * mechanism, so this module exports a plain fetch handler that serve.ts
 * dispatches to at /api/engine. It intentionally exports no `Route`.
 */
import { engineApiFetch } from "../../lib/api/engineApi";
export { engineApiFetch as handler };