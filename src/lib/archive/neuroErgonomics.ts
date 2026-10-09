// ============================================================================
// NeuroPulse AI — Autonomous Neuro-Ergonomic platform
// Client-side engine: optical heuristics, sensory audit, strain assessment,
// adaptive reset routing. Pure functions + a lightweight blink detector, so the
// whole session runs in the browser with no backend.
//
// POSITIONING: This is a workplace-wellness / supportive tool. All metrics are
// estimates for wellness support only — NOT medical diagnoses. Micro-
// interventions are supportive suggestions, not medical direction.
// ============================================================================

export const NEURAL_STRAIN_THRESHOLD = 65; // 0..100 — exceeded => resets trigger
export const STATIC_LOAD_MINUTES = 30; // sustained static posture => resets trigger

export const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
export const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

// ---------------------------------------------------------------------------
// Step 1 — NeuroPulse Optical Tracker (bio_cognitive_scanner)
// Metrics: blink_rate, cervical_angle, focal_fixation_fatigue
// ---------------------------------------------------------------------------

export interface OpticalMetrics {
  blinkRate: number; // blinks per minute
  cervicalAngle: number; // degrees — forward-head heuristic estimate
  focalFixationFatigue: number; // 0..100 heuristic estimate
  source: "webcam" | "manual";
}

// Raw per-frame signals extracted from one video frame (no ML — pixel heuristics).
export interface FrameSignals {
  /** 0..255 — how dark the "eye strip" region is (high = dark pupils visible). */
  eyeDarkness: number;
  /** 0..1 — proxy for forward-head posture (top-of-head band darkness vs eye band). */
  headForward: number;
  /** px — movement of the dark-eye centroid vs the previous frame (fixation jitter). */
  jitter: number;
  /** x,y centroid of dark pixels in the eye strip, for jitter computation. */
  centroid: { x: number; y: number };
}

// Regions are proportions of the 4:3 frame; the user is asked to center their
// face. All of this is explicitly heuristic.
const TOP_BAND = { x0: 0.2, x1: 0.8, y0: 0.04, y1: 0.3 };
const EYE_BAND = { x0: 0.22, x1: 0.78, y0: 0.33, y1: 0.66 };
const DARK_PX = 70; // luminance threshold for "dark" pixels in the eye band

export function analyzeFrame(
  image: ImageData,
  prev?: FrameSignals,
): FrameSignals {
  const { width: w, height: h, data } = image;

  const bandStats = (bx0: number, bx1: number, by0: number, by1: number) => {
    const x0 = Math.floor(w * bx0);
    const x1 = Math.min(w - 1, Math.floor(w * bx1));
    const y0 = Math.floor(h * by0);
    const y1 = Math.min(h - 1, Math.floor(h * by1));
    let lumSum = 0;
    let n = 0;
    // Weighted centroid of dark pixels (for jitter / fixation steadiness).
    let cx = 0;
    let cy = 0;
    let darkCount = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = (y * w + x) * 4;
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        lumSum += lum;
        n++;
        if (lum < DARK_PX) {
          cx += x;
          cy += y;
          darkCount++;
        }
      }
    }
    const meanLum = n ? lumSum / n : 128;
    return {
      darkness: 255 - meanLum, // high = dark region
      centroid:
        darkCount > 0
          ? { x: cx / darkCount, y: cy / darkCount }
          : { x: (x0 + x1) / 2, y: (y0 + y1) / 2 },
    };
  };

  const top = bandStats(TOP_BAND.x0, TOP_BAND.x1, TOP_BAND.y0, TOP_BAND.y1);
  const eye = bandStats(EYE_BAND.x0, EYE_BAND.x1, EYE_BAND.y0, EYE_BAND.y1);

  // Forward-head proxy: when the head pitches forward, the crown/hair band
  // looms larger relative to the eye band, so the top/eye darkness ratio
  // rises. Baseline ratio ~0.5-0.8 for a centered upright face.
  const ratio = eye.darkness > 0 ? top.darkness / eye.darkness : 0.5;
  const headForward = clamp((ratio - 0.7) / 0.5, 0, 1);

  const jitter = prev
    ? Math.hypot(eye.centroid.x - prev.centroid.x, eye.centroid.y - prev.centroid.y)
    : 0;

  return {
    eyeDarkness: eye.darkness,
    headForward,
    jitter,
    centroid: eye.centroid,
  };
}

// Blink detector: a blink = the eye strip suddenly gets *lighter* (closed lids
// cover dark pupils), i.e. eyeDarkness dips well below its rolling baseline and
// then recovers. Debounced with a cooldown so one blink counts once.
export class BlinkDetector {
  private baseline = 35;
  private active = false;
  private cooldownUntil = 0;
  private notSeen = 0;
  blinks = 0;

  sample(eyeDarkness: number, nowMs: number): void {
    this.baseline = this.baseline * 0.94 + eyeDarkness * 0.06;
    const dip = this.baseline - eyeDarkness; // positive = lighter than baseline (lid closed)
    if (dip > 11 && !this.active && nowMs > this.cooldownUntil) {
      this.active = true;
      this.notSeen = 0;
    } else if (this.active) {
      if (dip < 5 && this.notSeen > 1) {
        // came back to baseline for ≥2 frames — a completed blink
        this.blinks++;
        this.cooldownUntil = nowMs + 380;
        this.active = false;
      } else {
        this.notSeen++;
      }
    }
  }
}

// Turn collected scan data into the three bio-cognitive metrics.
export function estimateOpticalMetrics(input: {
  blinks: number;
  durationMs: number;
  headForwardSamples: number[];
  jitterSamples: number[];
}): OpticalMetrics {
  const minutes = Math.max(input.durationMs / 60000, 0.05);
  const blinkRate = clamp(input.blinks / minutes, 0, 40);
  // Forward-head heuristic: 0..1 proxy maps to an estimated 0..35° angle.
  const cervicalAngle = Math.round(clamp(mean(input.headForwardSamples), 0, 1) * 35);
  // Fatigue heuristic: deviation from a typical ~15 bpm resting cadence,
  // plus fixation jitter, plus sustained-scan demand.
  const blinkScore = clamp(Math.abs(blinkRate - 15) * 3.2, 0, 38);
  const jitterScore = clamp(mean(input.jitterSamples) * 5, 0, 34);
  const cadence = clamp(input.durationMs / 11000, 0, 1) * 28;
  const focalFixationFatigue = Math.round(clamp(blinkScore + jitterScore + cadence, 0, 100));
  return {
    blinkRate: Math.round(blinkRate * 10) / 10,
    cervicalAngle,
    focalFixationFatigue,
    source: "webcam",
  };
}

// ---------------------------------------------------------------------------
// Step 2 — Neuro-Ergonomic Audit Engine (pda_cognitive_generator)
// Outputs: workspace_sensory_profile, hardware_manifest
// ---------------------------------------------------------------------------

export interface SensoryAnswers {
  screenRefresh: 60 | 75 | 120 | 144;
  seatingAngle: "open" | "neutral" | "slouched" | "reclined";
  lighting: "natural" | "overhead" | "dim" | "harsh";
  glare: "none" | "some" | "significant";
  viewingDistance: "close" | "mid" | "far";
  ambientNoise: "quiet" | "moderate" | "loud";
  deskSetup: "laptop" | "laptopMonitor" | "monitorRiser" | "standing";
  /** minutes of continuous static seated load before this session */
  sessionMinutes: number;
  /** breaks taken in the last ~2 h */
  breaksTaken: number;
}

export interface SensoryProfile {
  visual: number; // screen frequency + viewing distance + glare
  lighting: number;
  posture: number;
  acoustic: number;
  overall: number; // workspace_sensory_profile (0..100)
}

export interface HardwareRecommendation {
  item: string;
  reason: string;
}

export interface HardwareManifest {
  priorities: string[];
  recommendations: HardwareRecommendation[];
  keep: string[];
}

const SCORE = {
  screenRefresh: { 60: 28, 75: 20, 120: 8, 144: 4 },
  seatingAngle: { open: 6, neutral: 16, slouched: 48, reclined: 32 },
  lighting: { natural: 10, overhead: 26, dim: 52, harsh: 66 },
  glare: { none: 0, some: 30, significant: 60 },
  viewingDistance: { close: 36, mid: 12, far: 28 },
  ambientNoise: { quiet: 5, moderate: 26, loud: 56 },
  deskSetup: { laptop: 42, laptopMonitor: 20, monitorRiser: 12, standing: 26 },
} as const;

export function buildSensoryProfile(a: SensoryAnswers): SensoryProfile {
  const visual = Math.round(
    clamp(SCORE.screenRefresh[a.screenRefresh] * 0.45 + SCORE.viewingDistance[a.viewingDistance] * 0.3 + SCORE.glare[a.glare] * 0.25, 0, 100),
  );
  const lighting = Math.round(clamp(SCORE.lighting[a.lighting] * 0.6 + SCORE.glare[a.glare] * 0.4, 0, 100));
  const posture = Math.round(clamp(SCORE.seatingAngle[a.seatingAngle] * 0.7 + SCORE.deskSetup[a.deskSetup] * 0.3, 0, 100));
  const acoustic = Math.round(clamp(SCORE.ambientNoise[a.ambientNoise], 0, 100));
  return {
    visual,
    lighting,
    posture,
    acoustic,
    overall: Math.round(clamp(visual * 0.35 + posture * 0.3 + lighting * 0.2 + acoustic * 0.15, 0, 100)),
  };
}

export function buildHardwareManifest(a: SensoryAnswers, p: SensoryProfile): HardwareManifest {
  const recommendations: HardwareRecommendation[] = [];
  const keep: string[] = [];

  if (a.screenRefresh < 120) {
    recommendations.push({
      item: "High-refresh monitor (≥ 120 Hz)",
      reason: "Lower flicker/strobing demand on focal fixation; pair with a 120 Hz+ refresh for sustained screen work.",
    });
  } else {
    keep.push("High-refresh display");
  }

  if (a.viewingDistance === "close") {
    recommendations.push({
      item: "Push monitor to 50–75 cm arm's-length",
      reason: "Closer than that increases accommodative (near-focus) load and blink suppression.",
    });
  }
  if (a.viewingDistance === "far") {
    recommendations.push({
      item: "Adjust font/zoom instead of leaning in",
      reason: "Reading at > 75 cm at small text drives forward-head posture; raise text scale and keep the screen at arm's length.",
    });
  }

  if (a.glare !== "none") {
    recommendations.push({
      item: "Anti-glare screen filter + reposition away from windows",
      reason: "Glare forces squinting, uneven lighting and measurable fixation strain.",
    });
  }
  if (a.lighting === "dim" || a.lighting === "harsh" || a.glare === "significant") {
    recommendations.push({
      item: "Bias lighting behind the monitor (~500 lux, neutral tone)",
      reason: "Even background luminance reduces pupil oscillation and harsh contrast flicker.",
    });
  }
  if (a.seatingAngle === "slouched" || a.seatingAngle === "reclined") {
    recommendations.push({
      item: "Ergonomic chair with lumbar support + monitor at eye level",
      reason: "Restores an open hip/knee (~100°) posture and drops cervical loading.",
    });
  }
  if (a.deskSetup === "laptop") {
    recommendations.push({
      item: "Laptop riser/stand to eye height + external keyboard",
      reason: "A laptop flat on the desk forces a > 20° downward gaze; separate keyboard lets the screen rise to eye level.",
    });
  }
  if (a.ambientNoise === "moderate" || a.ambientNoise === "loud") {
    recommendations.push({
      item: "Closed-back / noise-cancelling headphones (or quiet-zone policy)",
      reason: "Sustained acoustic load raises overall cognitive strain even when you think you've adapted.",
    });
  }
  if (a.deskSetup === "standing" || a.seatingAngle === "open") {
    keep.push("Open-posture / standing setup");
  }
  if (a.lighting === "natural") keep.push("Natural light source");
  if (a.ambientNoise === "quiet") keep.push("Low-noise environment");

  const priorities = [...recommendations]
    .sort((x, y) => x.item.length - y.item.length) // stable-ish order; keep insertion otherwise
    .slice(0, 3)
    .map((r) => r.item);

  return { priorities, recommendations, keep };
}

// ---------------------------------------------------------------------------
// Step 3 — Adaptive Neural Reset Router (autonomous_cognitive_reset)
// Trigger flags: neural_strain_threshold_exceeded, static_load_30m
// ---------------------------------------------------------------------------

export interface StrainDriver {
  label: string;
  value: number; // 0..100
  weight: number; // 0..1
  contribution: number; // value * weight (of total)
}

export interface StrainAssessment {
  strainScore: number; // 0..100
  band: "low" | "moderate" | "elevated";
  neuralStrainThresholdExceeded: boolean;
  staticLoad30m: boolean;
  drivers: StrainDriver[];
}

export function assessStrain(o: OpticalMetrics, a: SensoryAnswers, p: SensoryProfile): StrainAssessment {
  const opticalStrain = clamp(
    clamp(Math.abs(o.blinkRate - 15) * 4, 0, 100) * 0.4 +
      (o.cervicalAngle / 35) * 100 * 0.35 +
      o.focalFixationFatigue * 0.25,
    0,
    100,
  );
  const staticLoad = clamp((a.sessionMinutes / STATIC_LOAD_MINUTES) * 100, 0, 100);
  const strainScore = Math.round(
    clamp(opticalStrain * 0.45 + p.overall * 0.35 + staticLoad * 0.2, 0, 100),
  );
  const neuralStrainThresholdExceeded = strainScore >= NEURAL_STRAIN_THRESHOLD;
  const staticLoad30m = a.sessionMinutes >= STATIC_LOAD_MINUTES;
  const band = strainScore >= NEURAL_STRAIN_THRESHOLD ? "elevated" : strainScore >= 45 ? "moderate" : "low";
  return {
    strainScore,
    band,
    neuralStrainThresholdExceeded,
    staticLoad30m,
    drivers: [
      { label: "Optical strain", value: Math.round(opticalStrain), weight: 0.45, contribution: Math.round(opticalStrain * 0.45) },
      { label: "Sensory load", value: p.overall, weight: 0.35, contribution: Math.round(p.overall * 0.35) },
      { label: "Static load", value: Math.round(staticLoad), weight: 0.2, contribution: Math.round(staticLoad * 0.2) },
    ],
  };
}

// ---------------------------------------------------------------------------
// Reset plan — dynamic micro-interventions with explicit timing
// ---------------------------------------------------------------------------

export interface MicroIntervention {
  id: string;
  type: "focus-pacing" | "micro-break" | "isometric";
  title: string;
  duration: string;
  timing: string;
  detail: string;
}

export interface ResetPlan {
  triggered: boolean;
  triggerReason: string[];
  interventions: MicroIntervention[];
  note: string;
}

export function buildResetPlan(strain: StrainAssessment, p: SensoryProfile): ResetPlan {
  const loadLabel = (v: number) => (v >= 60 ? "high" : v >= 30 ? "moderate" : "low");
  const postureFlag = p.posture >= 60;

  if (strain.neuralStrainThresholdExceeded || strain.staticLoad30m) {
    const reasons: string[] = [];
    if (strain.neuralStrainThresholdExceeded)
      reasons.push(`Neural-strain score ${strain.strainScore}/100 exceeded route threshold (${NEURAL_STRAIN_THRESHOLD})`);
    if (strain.staticLoad30m)
      reasons.push(`Static load ≥ ${STATIC_LOAD_MINUTES} min of continuous seated/static posture`);
    const interventions: MicroIntervention[] = [
      {
        id: "mb-now",
        type: "micro-break",
        title: "90-second eye-reset micro-break",
        duration: "90 s",
        timing: "Now",
        detail: "20-20-20 pattern: every 20 s look 20 ft away for 20 s. Close your eyes for 5 s twice. Then stand up and roll the shoulders.",
      },
      {
        id: "fp-focus",
        type: "focus-pacing",
        title: "25 / 5 focus-pacing block",
        duration: "25 min work · 5 min reset",
        timing: "Next block, repeat",
        detail: "Work in 25-min sprints with a hard 5-min reset between them. Keeps focal-fixation demand in recovery windows instead of continuous.",
      },
      {
        id: "iso-shoulder",
        type: "isometric",
        title: "Shoulder-blade squeeze",
        duration: "3 × 10 s",
        timing: "Every 25 min reset",
        detail: "Stand tall, squeeze shoulder blades together 10 s, release 5 s — three rounds. Counteracts forward-head / slouched cervical loading.",
      },
      ...(postureFlag
        ? [
            {
              id: "iso-wall",
              type: "isometric" as const,
              title: "Wall sit",
              duration: "3 × 30 s",
              timing: "During the next micro-break",
              detail: "Slide down a wall to ~90° knee bend, hold 30 s, rest 20 s — three rounds. Re-engages legs and resets seated load.",
            },
          ]
        : []),
      ...(strain.staticLoad30m
        ? [
            {
              id: "mb-stand",
              type: "micro-break" as const,
              title: "2-minute stand + walked reset",
              duration: "2 min",
              timing: "Now",
              detail: "Static load passed 30 minutes — stand, walk ~20 steps, and change posture before resuming.",
            },
          ]
        : []),
    ];
    return {
      triggered: true,
      triggerReason: reasons,
      interventions,
      note: "Your strain signals crossed the router threshold, so the Adaptive Reset Router activated dynamic micro-interventions now. These are supportive suggestions — honor them when you can, and always follow medical advice over any wellness guidance.",
    };
  }

  // Below threshold: proactive maintenance routing.
  return {
    triggered: false,
    triggerReason: [
      `Neural-strain score ${strain.strainScore}/100 is below the ${NEURAL_STRAIN_THRESHOLD} route threshold and static load is under ${STATIC_LOAD_MINUTES} min`,
    ],
    interventions: [
      {
        id: "fp-maintain",
        type: "focus-pacing",
        title: "Calibrated focus pacing (52 / 17)",
        duration: "52 min focus · 17 min reset",
        timing: "Ongoing rhythm",
        detail: `Sensory load is ${loadLabel(p.overall)} — keep a generous focus/pause rhythm and swap to 25/5 if strain climbs.`,
      },
      {
        id: "mb-20",
        type: "micro-break",
        title: "20-20-20 check-in",
        duration: "20 s",
        timing: "Every 20 min",
        detail: "Every 20 minutes, look 20 feet away for 20 seconds — resets accommodative focus and blink rate.",
      },
      {
        id: "iso-desk",
        type: "isometric",
        title: "Desk push (isometric press)",
        duration: "3 × 15 s",
        timing: "Once per hour",
        detail: "Press palms into the desk edge with light effort for 15 s, relax 10 s — activates the core and upper back without leaving your chair.",
      },
    ],
    note: "Strain is below the router threshold, so no urgent resets fired — this is a maintenance plan to keep you in the green zone. It is supportive guidance, not medical advice.",
  };
}