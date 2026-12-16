"use client";

import { useEffect, useRef } from "react";
import Strands from "@/components/Strands";
import { useTheme } from "@/lib/theme";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

interface BulbulOrbProps {
  state?: OrbState;
  size?: number;
  className?: string;
  onClick?: () => void;
  ariaLabel?: string;
  interactive?: boolean;
  lightMode?: boolean;
  /** Live mic level (0..1), read every frame. Drives the strands and the
   *  pulsing rings so the orb visibly moves with your voice. */
  level?: () => number;
}

const STATE_CONFIG: Record<
  OrbState,
  {
    colors: string[];
    energy: number;
    speed: number;
    amplitude: number;
    waviness: number;
    listening: boolean;
  }
> = {
  // Dark theme: the app icon's cyan → blue → violet waves on deep navy.
  idle: {
    colors: [
      "#22d3ee",
      "#38bdf8",
      "#3b82f6",
      "#6366f1",
      "#8b5cf6",
      "#a855f7",
      "#0ea5e9",
    ],
    energy: 0.48,
    speed: 0.85,
    amplitude: 0.9,
    waviness: 0.95,
    listening: false,
  },
  listening: {
    colors: [
      "#22d3ee",
      "#3b82f6",
      "#a855f7",
      "#d946ef",
      "#f472b6",
      "#67e8f9",
      "#6366f1",
    ],
    energy: 0.88,
    speed: 1.35,
    amplitude: 1.25,
    waviness: 1.25,
    listening: true,
  },
  thinking: {
    colors: [
      "#6366f1",
      "#8b5cf6",
      "#a855f7",
      "#c4b5fd",
      "#3b82f6",
      "#22d3ee",
      "#4f46e5",
    ],
    energy: 0.78,
    speed: 1.8,
    amplitude: 1.05,
    waviness: 1.4,
    listening: false,
  },
  speaking: {
    colors: [
      "#22d3ee",
      "#3b82f6",
      "#a855f7",
      "#67e8f9",
      "#818cf8",
      "#d946ef",
      "#0ea5e9",
    ],
    energy: 0.85,
    speed: 1.25,
    amplitude: 1.2,
    waviness: 1.15,
    listening: true,
  },
};

/** Light theme keeps the original forest-and-cream strands. */
const LIGHT_COLORS: Record<OrbState, string[]> = {
  idle: [
    "#123524",
    "#1f6e4a",
    "#52b788",
    "#bce3c6",
    "#a7b86e",
    "#e9c46a",
    "#2a9d8f",
  ],
  listening: [
    "#123524",
    "#2d936c",
    "#52b788",
    "#d8f3dc",
    "#f4a261",
    "#e76f51",
    "#1b4332",
  ],
  thinking: [
    "#123524",
    "#3a5a40",
    "#588157",
    "#dad7cd",
    "#5e548e",
    "#9f86c0",
    "#1f6e4a",
  ],
  speaking: [
    "#123524",
    "#1f6e4a",
    "#a7b86e",
    "#fbe89c",
    "#f4a261",
    "#52b788",
    "#2a9d8f",
  ],
};

export function BulbulOrb({
  state = "idle",
  size = 200,
  className = "",
  onClick,
  ariaLabel = "Echo voice strands",
  interactive = true,
  lightMode,
  level,
}: BulbulOrbProps) {
  const cfg = STATE_CONFIG[state];
  const { theme } = useTheme();
  const light = lightMode ?? theme === "light";
  const live = !!level && state === "listening";
  const wrapRef = useRef<HTMLDivElement>(null);

  // Write the level into a CSS variable each frame: the rings scale and
  // glow with the voice without re-rendering React.
  useEffect(() => {
    const el = wrapRef.current;
    if (!live || !el || !level) return;
    let raf = 0;
    const loop = () => {
      el.style.setProperty("--lvl", level().toFixed(3));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      el.style.setProperty("--lvl", "0");
    };
  }, [live, level]);

  const inner = (
    <div
      ref={wrapRef}
      className={`orb-live relative ${live ? "is-live" : ""} state-${state} ${className}`}
      style={{ width: size, height: size }}
    >
      <span className="orb-aura" aria-hidden="true" />
      <span className="orb-ring r1" aria-hidden="true" />
      <span className="orb-ring r2" aria-hidden="true" />
      <span className="orb-ring r3" aria-hidden="true" />
      <div className="relative size-full overflow-hidden rounded-full">
        <Strands
          colors={light ? LIGHT_COLORS[state] : cfg.colors}
          count={4}
          speed={cfg.speed}
          amplitude={cfg.amplitude}
          waviness={cfg.waviness}
          thickness={1.05}
          glow={0.95}
          glass={true}
          refraction={1.05}
          dispersion={0.85}
          rim={1.0}
          energy={live ? 0.32 : cfg.energy}
          listening={cfg.listening}
          level={live ? level : undefined}
          interactive={interactive}
          clickPulse={true}
          lightMode={light}
        />
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className="group relative inline-grid place-items-center rounded-full transition-transform duration-300 hover:scale-[1.03] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        {inner}
      </button>
    );
  }

  return inner;
}
