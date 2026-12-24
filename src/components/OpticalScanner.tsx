import { useCallback, useEffect, useRef, useState } from "react";
import {
  PHASES,
  SCAN_MS,
  OpticalScanSession,
  phaseAt,
  type PhaseName,
  type TargetFrameState,
} from "~/lib/opticalHeuristics";
import type { OpticalMetric } from "~/lib/concussion";

interface Props {
  onComplete: (result: { metrics: OpticalMetric[]; signalOk: boolean }) => void;
}

type State = "idle" | "starting" | "live" | "done" | "error";

const PHASE_LABEL: Record<PhaseName, { title: string; desc: string }> = {
  pupillary: { title: "Pupillary response", desc: "A soft brightness pulse will flash — keep your eyes open and relaxed." },
  saccade: { title: "Saccade / latency", desc: "Follow the dot as it jumps left and right — move your eyes, not your head." },
  pursuit: { title: "Smooth pursuit", desc: "Track the dot as it glides slowly side to side without blinking." },
  convergence: { title: "Convergence", desc: "Watch the dot as it moves inward toward the centre — feel both eyes working together." },
};

/** The one failure message (item 1: it must only appear on a real failure). */
const CAMERA_ERROR_MSG =
  "Webcam unavailable or denied. Use the manual fallback above — it maps to the same optical metrics.";

/** Dot position 0–100 (percent across the stage) for the current elapsed ms. */
function dotPosition(elapsedMs: number): { x: number; flash: boolean; jump: boolean; visible: boolean } {
  const phase = phaseAt(elapsedMs);
  if (phase === "pupillary") {
    const t = elapsedMs - PHASES.pupillary[0];
    return { x: 50, flash: Math.floor(t / 700) % 2 === 0, jump: false, visible: false };
  }
  if (phase === "saccade") {
    const t = elapsedMs - PHASES.saccade[0];
    const slot = Math.floor(t / 900);
    return { x: slot % 2 === 0 ? 22 : 78, flash: false, jump: false, visible: true };
  }
  if (phase === "pursuit") {
    const t = elapsedMs - PHASES.pursuit[0];
    return {
      x: 50 + 30 * Math.sin((2 * Math.PI * t) / 2600),
      flash: false,
      jump: false,
      visible: true,
    };
  }
  const t = elapsedMs - PHASES.convergence[0];
  const cycle = 1900;
  const p = (t % cycle) / cycle; // 0→1 ramp
  const inward = p < 0.5 ? 1 - (p / 0.5) * 0.7 : (p - 0.5) / 0.5 * 0.7; // edges → centre, centre → edges
  const side = Math.floor(t / cycle) % 2 === 0 ? 1 : -1;
  const x = 50 + side * inward * 28; // alternate which side the target starts from
  return { x, flash: false, jump: false, visible: true };
}

export function OpticalScanner({ onComplete }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef<OpticalScanSession | null>(null);
  const rafRef = useRef(0);
  const [state, setState] = useState<State>("idle");
  const [msg, setMsg] = useState("");
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<PhaseName>("pupillary");
  const [dotX, setDotX] = useState(50);
  const [flashOn, setFlashOn] = useState(false);
  const [dotVisible, setDotVisible] = useState(true);
  const [motion, setMotion] = useState(0);
  const [showFeed, setShowFeed] = useState(true);
  /** Visible "camera off" state — proof the stream is released, not just assumed. */
  const [cameraOff, setCameraOff] = useState(true);

  /* ------------------------------------------------------------------ */
  /* ITEM 2 — stream lifecycle. `stop` is the ONE place a camera stream   */
  /* is released, and it is called on every exit path:                    */
  /*   1. failure/error        4. leaving the step (unmount)              */
  /*   2. retry (before opening the new one)  5. results page             */
  /*   3. scan finished                                                   */
  /* ------------------------------------------------------------------ */
  const stop = useCallback((reason: string = "manual") => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      // stop EVERY track (video + any audio) so the camera light goes out and
      // no orphaned MediaStreamTrack survives a retry.
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* already ended — nothing to do */
        }
      }
    }
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        /* not playing */
      }
      try {
        video.srcObject = null;
      } catch {
        /* no stream attached */
      }
    }
    setCameraOff(true);
    if (typeof window !== "undefined") {
      // eslint-disable-next-line no-console
      console.debug(`[OpticalScanner] camera stopped (${reason}) — held tracks:`, 0);
    }
  }, []);

  // Verification hooks + unmount cleanup. Leaving the optical step unmounts this
  // component, which releases the camera here (no stream survives into results).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const w = window as unknown as {
      __ocuconCameraTracks?: () => number;
      __ocuconStopCamera?: () => void;
    };
    w.__ocuconCameraTracks = () =>
      streamRef.current?.getTracks().filter((t) => t.readyState === "live").length ?? 0;
    w.__ocuconStopCamera = () => {
      stop("page");
    };
    return () => {
      delete w.__ocuconCameraTracks;
      delete w.__ocuconStopCamera;
      stop("unmount");
    };
  }, [stop]);

  /**
   * ITEM 1 — the <video> element is always mounted (see the JSX stage below), so
   * this resolves on the first frame. It stays as a belt-and-braces wait so no
   * code path can ever attach a stream to a missing element.
   */
  const waitForVideo = async (): Promise<HTMLVideoElement> => {
    for (let i = 0; i < 120; i++) {
      const video = videoRef.current;
      if (video) return video;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    throw new Error("video element not mounted");
  };

  const start = async () => {
    stop("before-start"); // ITEM 2: never open a second stream without closing the first
    setState("starting");
    setMsg("");
    setProgress(0);
    setCameraOff(true);
    try {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        throw new Error("getUserMedia unsupported");
      }
      // (1) element first, (2) permission + stream second — never the reverse.
      const video = await waitForVideo();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: "user" },
        audio: false,
      });
      // Assign immediately: any later failure still has a handle to stop.
      streamRef.current = stream;
      // If the track ends (permission revoked, device unplugged) release + surface it.
      for (const track of stream.getTracks()) {
        track.addEventListener("ended", () => {
          if (streamRef.current === stream) {
            stop("track-ended");
            setState("error");
            setMsg(CAMERA_ERROR_MSG);
          }
        });
      }
      sessionRef.current = new OpticalScanSession();
      video.srcObject = stream;
      await video.play();
      setCameraOff(false);
      setState("live");
      setMsg("Keep your face centred. Follow the instructions for each phase.");
      const t0 = performance.now();
      let lastFrame = 0;
      let prevDot = 50;
      const tick = (now: number) => {
        if (now - lastFrame < 200) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        lastFrame = now;
        const elapsed = now - t0;
        const canvas = canvasRef.current;
        const sess = sessionRef.current;
        if (video.readyState >= 2 && canvas && sess) {
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            try {
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const pos = dotPosition(elapsed);
              const target: TargetFrameState = {
                flash: pos.flash && pos.visible === false ? pos.flash : false,
                jump: pos.visible && pos.x !== prevDot,
              };
              sess.processFrame(img, elapsed, target);
              prevDot = pos.x;
              setDotX(pos.x);
              setFlashOn(pos.flash);
              setDotVisible(pos.visible);
              setPhase(phaseAt(elapsed));
              setMotion(Math.round(sess.acc.maxMotion * 1000) / 1000);
            } catch {
              /* transient secure-context/no-image errors are ignored */
            }
          }
        }
        setProgress(Math.min(100, Math.round((elapsed / SCAN_MS) * 100)));
        if (elapsed >= SCAN_MS) finish();
        else rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      stop("start-failed"); // ITEM 2: failure/error path always releases the stream
      setState("error");
      setMsg(CAMERA_ERROR_MSG);
    }
  };

  const finish = () => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    const sess = sessionRef.current;
    setState("done");
    if (!sess) {
      setMsg("Scan interrupted — please retry or use the manual fallback.");
      stop("finished-no-session");
      onComplete({ metrics: [], signalOk: false });
      return;
    }
    const { metrics, signalOk } = sess.estimate();
    if (metrics.length === 0 || !signalOk) {
      setMsg(
        signalOk
          ? "Not enough frames captured — please retry or use the manual fallback."
          : "Low camera signal — the estimate would be unreliable. Use the manual fallback for a structured self-report instead."
      );
      stop("finished-low-signal");
      onComplete({ metrics, signalOk });
    } else {
      setMsg("Optical capture complete.");
      stop("finished"); // ITEM 2: scan finished → camera off before the result renders
      onComplete({ metrics, signalOk });
    }
  };

  /** Retry: release anything still open, then return to the start card. */
  const retry = () => {
    stop("retry");
    setState("idle");
    setProgress(0);
    setMsg("");
    setMotion(0);
    setDotVisible(true);
    setFlashOn(false);
  };

  const phaseInfo = PHASE_LABEL[phase];

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5">
      {state === "done" && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5 text-center">
          <p className="text-sm font-semibold text-emerald-300">{msg}</p>
          <p className="mt-2 text-[11px] font-semibold uppercase tracking-widest text-emerald-400/80">
            camera off — all tracks stopped
          </p>
          <button
            type="button"
            onClick={() => {
              retry(); // ITEM 2: release everything before opening a new stream
              void start();
            }}
            className="mt-3 rounded-lg border border-cyan-500/40 px-4 py-2 text-sm font-semibold text-cyan-300 transition hover:bg-cyan-500/10"
          >
            Re-run webcam capture
          </button>
        </div>
      )}
      {state !== "done" && (
        <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-black">
          {/*
            ITEM 1 — the <video> element is rendered unconditionally, so
            videoRef.current is non-null before getUserMedia() is ever called.
            The stream is attached to THIS element; the success path shows it.
          */}
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            aria-label="Live optical capture preview"
            className={`aspect-[4/3] w-full object-cover ${state === "live" && showFeed ? "" : "invisible"}`}
          />

          {state === "live" && (
            <>
              {/* bright-flash overlay for the pupillary phase */}
              {flashOn && (
                <div className="pointer-events-none absolute inset-0 bg-white/50 transition-opacity duration-150" />
              )}
              {/* target dot */}
              {dotVisible && (
                <div
                  className="pointer-events-none absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-300 shadow-[0_0_18px_rgba(103,232,249,0.9)]"
                  style={{ left: `${dotX}%` }}
                />
              )}
              {/* face guide */}
              <div className="pointer-events-none absolute inset-0">
                <div className="absolute left-1/2 top-1/2 h-36 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-white/25" />
              </div>
              <div className="absolute left-2 top-2">
                <span className="rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-cyan-300">
                  {phase}
                </span>
              </div>
            </>
          )}

          {state !== "live" && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80">
              <div className="max-w-sm p-6 text-center">
                {state === "error" && <p className="mb-3 text-sm font-semibold text-amber-300">{msg}</p>}
                {state === "starting" && <p className="font-mono text-sm text-cyan-300">INITIALIZING OPTICAL CAPTURE …</p>}
                {state === "idle" && (
                  <>
                    <p className="mb-1 text-xs font-bold uppercase tracking-widest text-cyan-300/80">
                      Optical assessment · webcam mode
                    </p>
                    <p className="mb-3 text-sm text-slate-400">
                      Four short tasks (~14 s total): pupil response to a brightness pulse, eye-tracking saccades, smooth
                      pursuit, and convergence. All frames are analysed on your device and never leave it.
                    </p>
                    <p className="mb-4 text-xs text-slate-500">
                      No webcam? Deny the prompt, or pick <strong>manual self-report</strong> below.
                    </p>
                    <button
                      type="button"
                      onClick={() => void start()}
                      className="rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-cyan-400"
                    >
                      START OPTICAL CAPTURE
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {state === "live" && (
        <div>
          <p className="mt-3 text-sm font-medium text-slate-200">{phaseInfo.title}</p>
          <p className="mt-0.5 text-xs text-slate-400">{phaseInfo.desc}</p>

          <div className="mt-3 space-y-2">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div className="h-full bg-cyan-400 transition-[width] duration-200" style={{ width: `${progress}%` }} />
            </div>
            <div className="flex items-center justify-between font-mono text-[11px] text-slate-500">
              <span>{msg}</span>
              <span className="text-cyan-300/80">{Math.round((progress / 100) * (SCAN_MS / 1000))} s</span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500">
                motion <span className="font-mono text-emerald-300">{motion.toFixed(3)}</span>
              </span>
              <button
                type="button"
                onClick={() => setShowFeed((v) => !v)}
                className="rounded border border-slate-700 px-2 py-1 text-slate-400 transition hover:text-cyan-300"
              >
                {showFeed ? "hide" : "show"} camera preview
              </button>
            </div>
          </div>
          <p className="mt-2 text-[11px] font-semibold uppercase tracking-widest text-emerald-400/80">
            camera on — live preview attached
          </p>
        </div>
      )}

      {state === "error" && (
        <button
          type="button"
          onClick={() => void start()}
          className="mt-3 w-full rounded-lg border border-cyan-500/40 px-4 py-2 text-sm font-semibold text-cyan-300 transition hover:bg-cyan-500/10"
        >
          RETRY CAMERA
        </button>
      )}

      {/*
        The capture canvas lives outside the live block so it is always mounted
        (the analysis loop never has to wait for a render to sample frames).
      */}
      <canvas ref={canvasRef} width={320} height={240} className="hidden" />

      {cameraOff && state !== "live" && (
        <p className="mt-2 text-center text-[11px] font-semibold uppercase tracking-widest text-slate-500">
          camera off — no stream held
        </p>
      )}

      <p className="mt-4 border-t border-slate-800 pt-3 text-[11px] leading-relaxed text-slate-500">
        Estimates only — uncalibrated oculomotor heuristics for decision support, not a clinical measurement. Captured
        frames never leave your browser.
      </p>
    </div>
  );
}
