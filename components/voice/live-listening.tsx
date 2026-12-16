"use client";

import { useEffect, useRef } from "react";
import { motion } from "motion/react";
import { Check, Mic, Plus } from "lucide-react";
import { BulbulOrb } from "@/components/bulbul-orb";
import type { useSpeech } from "@/lib/use-speech";

type Speech = ReturnType<typeof useSpeech>;

const BARS = 28;

/**
 * The capture panel: an orb that moves with your voice, a live level meter
 * and a REC timer, so it is always clear the mic is hearing you. Tap the
 * orb (or Done) to finish at once instead of waiting for the pause.
 */
export function LiveListening({
  speech,
  onSkip,
  onRetry,
  size = 184,
  hint = "Try “Spent 250 on lunch at Subway”",
}: {
  speech: Speech;
  onSkip: () => void;
  onRetry: () => void;
  size?: number;
  hint?: string;
}) {
  const { phase, heard, error, supported } = speech;
  const listening = phase === "listening";
  const processing = phase === "processing";
  const meterRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<HTMLSpanElement>(null);

  // Drive the meter bars and the timer straight from the mic each frame.
  useEffect(() => {
    if (!listening) return;
    let raf = 0;
    const history: number[] = Array(BARS).fill(0);
    let frame = 0;
    const loop = () => {
      const lvl = speech.level();
      if (frame++ % 2 === 0) {
        history.shift();
        history.push(lvl);
        const bars = meterRef.current?.children;
        if (bars) {
          for (let i = 0; i < bars.length; i++) {
            const v = history[i] ?? 0;
            (bars[i] as HTMLElement).style.transform =
              `scaleY(${(0.12 + v * 0.88).toFixed(3)})`;
            (bars[i] as HTMLElement).style.opacity = (0.35 + v * 0.65).toFixed(
              2,
            );
          }
        }
      }
      if (timerRef.current) {
        const s = Math.floor(speech.elapsed() / 1000);
        timerRef.current.textContent = `0:${String(s).padStart(2, "0")}`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [listening, speech]);

  const status = !supported
    ? "Voice isn't supported in this browser."
    : processing
      ? "Got it, working it out…"
      : listening
        ? heard
          ? "Hearing you. Pause or tap to finish"
          : "Listening… go ahead and speak"
        : error
          ? null
          : "Tap the orb to speak";

  return (
    <motion.div
      className="live-listening"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="live-rec" data-on={listening || undefined}>
        <span className="live-rec-dot" />
        <span>{listening ? "Rec" : processing ? "Sent" : "Ready"}</span>
        {listening && (
          <span ref={timerRef} className="tabular-nums">
            0:00
          </span>
        )}
      </div>

      <BulbulOrb
        state={processing ? "thinking" : listening ? "listening" : "idle"}
        size={size}
        level={speech.level}
        onClick={
          !supported
            ? undefined
            : listening
              ? speech.stop
              : processing
                ? undefined
                : onRetry
        }
        ariaLabel={listening ? "Finish speaking" : "Start speaking"}
      />

      <div
        ref={meterRef}
        className="live-meter"
        data-on={listening || undefined}
        aria-hidden="true"
      >
        {Array.from({ length: BARS }, (_, i) => (
          <span key={i} />
        ))}
      </div>

      <motion.p
        key={status ?? error ?? ""}
        className={`live-status ${heard && listening ? "is-heard" : ""} ${error && !status ? "is-error" : ""}`}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
      >
        {status ?? error}
      </motion.p>
      {!listening && !processing && !error && supported && (
        <p className="text-sm text-muted-foreground">{hint}</p>
      )}

      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          className="secondary-button !w-auto px-4"
          onClick={onSkip}
        >
          <Plus size={16} /> Type it
        </button>
        {supported && listening && (
          <motion.button
            type="button"
            className="primary-button !w-auto px-5"
            onClick={speech.stop}
            whileTap={{ scale: 0.96 }}
          >
            <Check size={16} /> Done
          </motion.button>
        )}
        {supported && !listening && !processing && (
          <motion.button
            type="button"
            className="primary-button !w-auto px-5"
            onClick={onRetry}
            whileTap={{ scale: 0.96 }}
          >
            <Mic size={16} /> {error ? "Try again" : "Speak"}
          </motion.button>
        )}
      </div>
    </motion.div>
  );
}
