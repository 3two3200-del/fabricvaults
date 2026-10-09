/**
 * OcuCognitive Engine — On-device optical heuristics (webcam mode)
 * ============================================================
 *
 * Memory-light, deterministic, fully client-side estimators for the four
 * oculomotor proxies measured during the webcam assessment:
 *
 *   PUPILLARY   — pupil-region response to on-screen brightness pulses.
 *   SACCADE     — gaze-response timing/accuracy when the target jumps.
 *   PURSUIT     — tracking smoothness (catch-up saccade rate) while following
 *                 a slowly moving target.
 *   CONVERGENCE — target-alignment effort when the target moves inward.
 *
 * IMPORTANT: every value this module produces is an ESTIMATE / heuristic
 * proxy for decision support — NOT a calibrated clinical measurement. It uses
 * luminance and motion statistics over downsampled webcam frames; it does not
 * run facial-recognition models, and frames never leave the device.
 *
 * The webcam mode is intentionally conservative: it reports a low-signal
 * condition and defers to the manual fallback whenever the captured motion and
 * contrast signals are too weak to estimate anything.
 */

import type { OpticalMetric } from "./concussion";

/* ------------------------------------------------------------------ */
/* Frame analysis                                                      */
/* ------------------------------------------------------------------ */

export interface FrameSignals {
  /** Darkest-region (pupil proxy) contrast vs overall luminance, 0–1. */
  pupilContrast: number;
  /** Mean absolute frame-to-frame luminance change, 0–1. */
  motionEnergy: number;
}

/** Raw luminance samples (downsampled) for the previous frame. */
export type RawFrame = { buf: Uint8Array; count: number; mean: number };

const SAMPLE_STEP = 6; // examine every 6th pixel → 1/36 of the frame

/**
 * Downsample a raw RGBA frame to luminance samples and compute pupil-contrast
 * + motion-energy signals vs the previous frame. Pure function — no DOM.
 */
export function analyzeFrame(frame: ImageData, prev: RawFrame | null): { signals: FrameSignals; raw: RawFrame } {
  const data = frame.data;
  const n = data.length / 4;
  const buf = new Uint8Array(Math.ceil(n / SAMPLE_STEP));
  let sum = 0;
  let darkest = 255;
  const minX = Math.floor(frame.width * 0.2);
  const maxX = Math.floor(frame.width * 0.8);
  const minY = Math.floor(frame.height * 0.25);
  const maxY = Math.floor(frame.height * 0.85);
  let j = 0;
  for (let i = 0; i < n; i += SAMPLE_STEP) {
    const px = (i % frame.width);
    const py = Math.floor(i / frame.width);
    // Luma (Rec. 601)
    const b = data[i * 4];
    const g = data[i * 4 + 1];
    const r = data[i * 4 + 2];
    const lum = (r * 0.299 + g * 0.587 + b * 0.114) | 0;
    buf[j++] = lum;
    sum += lum;
    // pupil proxy: darkest pixels inside the central face band
    if (px >= minX && px <= maxX && py >= minY && py <= maxY && lum < darkest) darkest = lum;
  }
  const count = j;
  const mean = count > 0 ? sum / count : 128;
  let motionEnergy = 0;
  if (prev && prev.count === count) {
    let diff = 0;
    const a = prev.buf;
    for (let k = 0; k < count; k++) {
      const d = a[k] - buf[k];
      diff += d < 0 ? -d : d;
    }
    motionEnergy = count > 0 ? diff / count / 255 : 0;
  }
  // pupilContrast = how much darker the pupil region is vs overall frame
  const pupilContrast = Math.min(1, Math.max(0, (mean - darkest) / 255));
  return { signals: { pupilContrast, motionEnergy }, raw: { buf, count, mean } };
}

/* ------------------------------------------------------------------ */
/* Session accumulation                                                */
/* ------------------------------------------------------------------ */

export interface PhaseTiming {
  pupillary: [number, number];
  saccade: [number, number];
  pursuit: [number, number];
  convergence: [number, number];
}

export const SCAN_MS = 14_000;
export const PHASES: PhaseTiming = {
  pupillary: [0, 3000],
  saccade: [3000, 6500],
  pursuit: [6500, 10_500],
  convergence: [10_500, 14_000],
};

export type PhaseName = keyof PhaseTiming;
export const PHASE_ORDER: PhaseName[] = ["pupillary", "saccade", "pursuit", "convergence"];

export function phaseAt(elapsedMs: number): PhaseName {
  for (const p of PHASE_ORDER) {
    const [start, end] = PHASES[p];
    if (elapsedMs >= start && elapsedMs < end) return p;
  }
  return "convergence";
}

/** Motion energy above this is treated as a deliberate eye/head movement. */
export const MOTION_SPIKE_THRESHOLD = 0.045;
/** Pursuit phase: fraction of frames spiking above which tracking is poor. */
export const PURSUIT_SPIKE_RATE_LIMIT = 0.07;
/** Convergence phase: fraction of frames spiking above which alignment is poor. */
export const CONVERGENCE_SPIKE_RATE_LIMIT = 0.09;
/** Saccade response window after a target jump (ms). */
export const SACCADE_RESPONSE_WINDOW_MS = 450;
/** Pupillary: a flash transition counts as observed only if pupilContrast or motion spikes. */
export const PUPILLARY_RESPONSE_MIN_CONTRAST_DELTA = 0.02;

export type SaccadeEvent = { jumpAt: number; responded: boolean };

export interface ScanAccumulator {
  frames: number;
  /** pupillary */
  flashTransitions: number;
  unresponsiveTransitions: number;
  /** saccade */
  jumps: number;
  saccadeMisses: number;
  /** pursuit / convergence */
  pursuitSpikes: number;
  pursuitFrames: number;
  convergenceSpikes: number;
  convergenceFrames: number;
  /** overall signal health */
  maxMotion: number;
  meanPupilContrast: number;
}

export function emptyAccumulator(): ScanAccumulator {
  return {
    frames: 0,
    flashTransitions: 0,
    unresponsiveTransitions: 0,
    jumps: 0,
    saccadeMisses: 0,
    pursuitSpikes: 0,
    pursuitFrames: 0,
    convergenceSpikes: 0,
    convergenceFrames: 0,
    maxMotion: 0,
    meanPupilContrast: 0,
  };
}

/**
 * OcuSync scan session: accumulates frame signals per phase. The UI drives
 * target behavior (flash brightness for pupillary, dot jumps / smooth motion /
 * inward motion) via `describeTarget(elapsed)`; this class only ingests frames
 * plus a boolean per phase describing whether the on-screen stimulus was
 * active, and converts the accumulators to 0–100 estimates at the end.
 */
export class OpticalScanSession {
  acc = emptyAccumulator();
  private prev: RawFrame | null = null;
  private lastJumpAt = 0;
  private lastJumpResponded = true;
  private prevJump = false;
  private lastFlashState = false;

  processFrame(frame: ImageData, elapsedMs: number, target: TargetFrameState): void {
    const { signals, raw } = analyzeFrame(frame, this.prev);
    this.prev = raw;
    const a = this.acc;
    a.frames++;
    a.maxMotion = Math.max(a.maxMotion, signals.motionEnergy);
    a.meanPupilContrast += signals.pupilContrast;

    const phase = phaseAt(elapsedMs);
    const spike = signals.motionEnergy > MOTION_SPIKE_THRESHOLD;

    if (phase === "pupillary") {
      // A flash transition -> expect a pupil-region or motion response.
      if (target.flash !== this.lastFlashState) {
        a.flashTransitions++;
        const responded =
          Math.abs(signals.pupilContrast - this.prevPupilContrast) >= PUPILLARY_RESPONSE_MIN_CONTRAST_DELTA || spike;
        if (!responded) a.unresponsiveTransitions++;
        this.lastFlashState = target.flash;
      }
      this.prevPupilContrast = signals.pupilContrast;
    } else if (phase === "saccade") {
      // Jump event = rising edge of target.jump (never double-counted).
      if (target.jump && !this.prevJump) {
        a.jumps++;
        this.lastJumpAt = elapsedMs;
        this.lastJumpResponded = false;
      }
      this.prevJump = target.jump;
      // While the response window is open, a motion/pupil spike counts as a response.
      if (!this.lastJumpResponded && elapsedMs - this.lastJumpAt < SACCADE_RESPONSE_WINDOW_MS) {
        if (spike || signals.pupilContrast > 0.2) this.lastJumpResponded = true;
      } else if (!this.lastJumpResponded) {
        a.saccadeMisses++;
        this.lastJumpResponded = true;
      }
    } else if (phase === "pursuit") {
      a.pursuitFrames++;
      if (spike) a.pursuitSpikes++;
    } else {
      a.convergenceFrames++;
      if (spike) a.convergenceSpikes++;
    }
  }

  private prevPupilContrast = 0;

  /** Convert the accumulated signals into the four 0–100 estimates. */
  estimate(): { metrics: OpticalMetric[]; signalOk: boolean } {
    const a = this.acc;
    if (a.frames < 8) return { metrics: [], signalOk: false };
    // Low signal: nothing moved and no pupil contrast → webcam estimate unreliable.
    const signalOk = a.maxMotion > 0.03 && a.meanPupilContrast / a.frames > 0.03;

    let pupillary = 50;
    if (a.flashTransitions > 0) {
      const unresponsive = a.unresponsiveTransitions / a.flashTransitions;
      pupillary = Math.round(100 * unresponsive);
    }

    let saccade = 50;
    if (a.jumps > 0) {
      saccade = Math.round(100 * (a.saccadeMisses / a.jumps));
    } else {
      saccade = 55; // no measurable jumps → conservative mid score
    }

    const pursuitRate = a.pursuitFrames > 0 ? a.pursuitSpikes / a.pursuitFrames : 0;
    const pursuit = Math.round(100 * Math.min(1, pursuitRate / PURSUIT_SPIKE_RATE_LIMIT));

    const convRate = a.convergenceFrames > 0 ? a.convergenceSpikes / a.convergenceFrames : 0;
    const convergence = Math.round(100 * Math.min(1, convRate / CONVERGENCE_SPIKE_RATE_LIMIT));

    const conf = signalOk ? "medium" : "low";
    const metrics: OpticalMetric[] = [
      {
        name: "pupillary",
        label: "Pupillary response heuristic",
        value: pupillary,
        confidence: conf,
        note: `Webcam proxy from ${a.flashTransitions} brightness-transition response(s).`,
      },
      {
        name: "saccade",
        label: "Saccade / latency proxy",
        value: saccade,
        confidence: conf,
        note: `Webcam proxy from ${a.jumps} target jump(s), ${a.saccadeMisses} missed.`,
      },
      {
        name: "pursuit",
        label: "Smooth-pursuit tracking",
        value: pursuit,
        confidence: conf,
        note: `Webcam proxy from catch-up saccade rate over ${a.pursuitFrames} tracking frames.`,
      },
      {
        name: "convergence",
        label: "Convergence heuristic",
        value: convergence,
        confidence: conf,
        note: `Webcam proxy from alignment effort over ${a.convergenceFrames} convergence frames.`,
      },
    ];
    return { metrics, signalOk };
  }
}

/** What the on-screen stimulus is doing for the current frame. */
export interface TargetFrameState {
  /** Pupillary phase: true while the bright overlay is flashing. */
  flash: boolean;
  /** Saccade phase: true on the frame a jump begins. */
  jump: boolean;
}