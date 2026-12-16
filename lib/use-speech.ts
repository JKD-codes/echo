/**
 * @file use-speech.ts
 * @description Voice capture with adaptive end-of-speech detection.
 *
 * MediaRecorder captures the audio; a Web Audio analyser watches its level.
 * The first moments of each capture measure the room's noise floor, and
 * speech is anything clearly above it, so a quiet mic still triggers and a
 * noisy room still ends. Recording stops:
 *   - a short pause after you finish speaking (`silenceMs`),
 *   - when `stop()` is called (tap to finish: uploads at once),
 *   - after `noSpeechMs` with no speech at all (nothing is uploaded),
 *   - at `maxMs`.
 * The finished clip goes to `onAudio`, which uploads it.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type SpeechPhase = "idle" | "listening" | "processing";

interface UseSpeechOptions {
  /** Receives the recorded clip once capture ends with speech in it. */
  onAudio?: (audio: Blob, filename: string) => void | Promise<void>;
  /** Called when capture ends without hearing anyone. */
  onNoSpeech?: () => void;
  /** Pause after speech that ends the capture. */
  silenceMs?: number;
  /** How long to wait for speech to begin before giving up. */
  noSpeechMs?: number;
  /** Hard limit on one capture. */
  maxMs?: number;
}

interface UseSpeechReturn {
  supported: boolean;
  phase: SpeechPhase;
  listening: boolean;
  /** True once the user's voice has been heard in this capture. */
  heard: boolean;
  error: string | null;
  /** The live input level, 0..1, smoothed. Read it in an animation frame. */
  level: () => number;
  /** Milliseconds since the capture started (0 when idle). */
  elapsed: () => number;
  start: () => void;
  /** Ends the capture now and uploads what was said. */
  stop: () => void;
  /** Ends the capture and throws the audio away. */
  cancel: () => void;
  /** Marks the upload finished (or failed) and returns to idle. */
  done: (error?: string | null) => void;
  reset: () => void;
}

/** Speech must sit this far above the noise floor (RMS units). */
const MIN_THRESHOLD = 0.012;
/** Speech this long, in total, counts as the user having spoken. */
const MIN_SPEECH_MS = 140;
/** Time spent measuring the room before deciding what speech is. */
const CALIBRATE_MS = 220;
/** The room is never assumed louder than this: someone who starts talking
 *  the instant the mic opens must not be measured as background noise. */
const MAX_FLOOR = 0.015;
/** Speech threshold ceiling: normal speech always clears it. */
const MAX_THRESHOLD = 0.045;

export function useSpeech(options: UseSpeechOptions = {}): UseSpeechReturn {
  const {
    onAudio,
    onNoSpeech,
    silenceMs = 750,
    noSpeechMs = 7000,
    maxMs = 20_000,
  } = options;

  const [supported, setSupported] = useState(false);
  const [phase, setPhase] = useState<SpeechPhase>("idle");
  const [heard, setHeard] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAtRef = useRef(0);
  const levelRef = useRef(0);
  const heardRef = useRef(false);
  /** Why the capture ended: decides whether the clip is uploaded. */
  const endRef = useRef<"upload" | "discard" | "nospeech">("upload");
  const phaseRef = useRef<SpeechPhase>("idle");

  const onAudioRef = useRef(onAudio);
  const onNoSpeechRef = useRef(onNoSpeech);
  useEffect(() => {
    onAudioRef.current = onAudio;
    onNoSpeechRef.current = onNoSpeech;
  }, [onAudio, onNoSpeech]);

  const setPhaseBoth = (p: SpeechPhase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  useEffect(() => {
    setSupported(
      typeof window !== "undefined" &&
        !!navigator.mediaDevices?.getUserMedia &&
        typeof window.MediaRecorder !== "undefined",
    );
  }, []);

  const teardown = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (maxTimerRef.current) clearTimeout(maxTimerRef.current);
    maxTimerRef.current = null;
    ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    levelRef.current = 0;
  }, []);

  /** Stops the recorder; its onstop handler decides what happens next. */
  const end = useCallback(
    (why: "upload" | "discard" | "nospeech") => {
      const rec = recRef.current;
      endRef.current = why;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      if (rec && rec.state !== "inactive") {
        // Show the hand-off immediately; the last chunk lands in onstop.
        if (why === "upload") setPhaseBoth("processing");
        try {
          rec.stop();
          return;
        } catch {
          /* fall through */
        }
      }
      teardown();
      recRef.current = null;
      if (phaseRef.current === "listening") setPhaseBoth("idle");
    },
    [teardown],
  );

  const start = useCallback(async () => {
    if (phaseRef.current === "listening") return;
    setError(null);
    setHeard(false);
    heardRef.current = false;

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Microphone access isn't supported in this browser.");
      return;
    }

    setPhaseBoth("listening");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch (e) {
      const err = e as { name?: string; message?: string };
      setError(
        err.name === "NotAllowedError" || err.name === "SecurityError"
          ? "Microphone access denied. Allow it in your browser's site settings."
          : err.name === "NotFoundError"
            ? "No microphone found."
            : (err.message ?? "Could not access microphone."),
      );
      setPhaseBoth("idle");
      return;
    }
    // Cancelled while the permission prompt was open.
    if ((phaseRef.current as SpeechPhase) !== "listening") {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    streamRef.current = stream;
    chunksRef.current = [];
    endRef.current = "upload";
    startedAtRef.current = performance.now();

    const mimeType =
      [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";

    let rec: MediaRecorder;
    try {
      rec = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 })
        : new MediaRecorder(stream);
    } catch (e) {
      teardown();
      setError(e instanceof Error ? e.message : "Recorder init failed");
      setPhaseBoth("idle");
      return;
    }
    recRef.current = rec;

    rec.ondataavailable = (event) => {
      if (event.data?.size > 0) chunksRef.current.push(event.data);
    };
    rec.onstop = () => {
      teardown();
      recRef.current = null;
      const chunks = chunksRef.current;
      chunksRef.current = [];
      const why = endRef.current;
      if (why === "discard") {
        setPhaseBoth("idle");
        return;
      }
      if (why === "nospeech" || !heardRef.current || chunks.length === 0) {
        setPhaseBoth("idle");
        setError("I didn't hear anything. Tap the orb and try again.");
        onNoSpeechRef.current?.();
        return;
      }
      const type = rec.mimeType || mimeType || "audio/webm";
      const ext = type.includes("mp4")
        ? "mp4"
        : type.includes("ogg")
          ? "ogg"
          : "webm";
      setPhaseBoth("processing");
      void onAudioRef.current?.(new Blob(chunks, { type }), `capture.${ext}`);
    };
    rec.onerror = () => {
      setError("Recording error.");
      endRef.current = "discard";
      teardown();
      recRef.current = null;
      setPhaseBoth("idle");
    };

    // --- Level meter + end-of-speech detection ------------------------
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new Ctx();
      ctxRef.current = ctx;
      void ctx.resume();
      const source = ctx.createMediaStreamSource(stream);
      // Voice band only: ignores rumble (fans, traffic) and hiss.
      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 120;
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 4000;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(highpass).connect(lowpass).connect(analyser);

      const buf = new Float32Array(analyser.fftSize);
      let floor = 0;
      let calibrated = false;
      // Quietest frame seen while calibrating: the room, not a voice.
      let calMin = Infinity;
      let speaking = false;
      let speechMs = 0;
      let lastVoiceAt = 0;
      let last = performance.now();

      const tick = () => {
        const now = performance.now();
        const dt = Math.min(100, now - last);
        last = now;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        const sinceStart = now - startedAtRef.current;

        if (!calibrated) {
          calMin = Math.min(calMin, rms);
          if (sinceStart >= CALIBRATE_MS) {
            floor = Math.min(MAX_FLOOR, calMin);
            calibrated = true;
          }
        }
        const on = Math.min(
          MAX_THRESHOLD,
          Math.max(MIN_THRESHOLD, floor * 2.2 + 0.006),
        );
        const off = on * 0.7;

        if (rms > (speaking ? off : on)) {
          speaking = true;
          speechMs += dt;
          lastVoiceAt = now;
          if (!heardRef.current && speechMs >= MIN_SPEECH_MS) {
            heardRef.current = true;
            setHeard(true);
          }
        } else {
          speaking = false;
          // The room got quieter: follow it down, slowly back up.
          if (calibrated)
            floor = Math.min(
              MAX_FLOOR,
              rms < floor
                ? floor * 0.9 + rms * 0.1
                : floor * 0.995 + rms * 0.005,
            );
        }

        // Smoothed 0..1 level for the UI, relative to the room.
        const raw = Math.min(1, Math.max(0, (rms - floor) / 0.12));
        const k = raw > levelRef.current ? 0.55 : 0.12;
        levelRef.current += (raw - levelRef.current) * k;

        if (heardRef.current && !speaking && now - lastVoiceAt >= silenceMs) {
          end("upload");
          return;
        }
        if (!heardRef.current && sinceStart >= noSpeechMs) {
          end("nospeech");
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // No analyser: assume speech and rely on tap-to-stop / maxMs.
      heardRef.current = true;
      setHeard(true);
    }

    maxTimerRef.current = setTimeout(
      () => end("upload"),
      Math.max(1000, maxMs),
    );

    try {
      rec.start(200);
    } catch (e) {
      teardown();
      recRef.current = null;
      setError(e instanceof Error ? e.message : "Could not start");
      setPhaseBoth("idle");
    }
  }, [end, maxMs, noSpeechMs, silenceMs, teardown]);

  const stop = useCallback(() => {
    if (phaseRef.current !== "listening") return;
    // A tap means "I'm done": upload whatever was said.
    if (recRef.current && chunksRef.current.length > 0) {
      heardRef.current = true;
      setHeard(true);
    }
    end("upload");
  }, [end]);

  const cancel = useCallback(() => {
    end("discard");
    setPhaseBoth("idle");
  }, [end]);

  const done = useCallback((err?: string | null) => {
    setError(err ?? null);
    setPhaseBoth("idle");
  }, []);

  const reset = useCallback(() => {
    setError(null);
    setHeard(false);
  }, []);

  const level = useCallback(() => levelRef.current, []);
  const elapsed = useCallback(
    () =>
      phaseRef.current === "listening" && startedAtRef.current
        ? performance.now() - startedAtRef.current
        : 0,
    [],
  );

  useEffect(
    () => () => {
      endRef.current = "discard";
      const rec = recRef.current;
      if (rec && rec.state !== "inactive") {
        try {
          rec.stop();
        } catch {
          /* noop */
        }
      }
      teardown();
    },
    [teardown],
  );

  return {
    supported,
    phase,
    listening: phase === "listening",
    heard,
    error,
    level,
    elapsed,
    start,
    stop,
    cancel,
    done,
    reset,
  };
}
