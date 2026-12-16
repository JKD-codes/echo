"use client";

import Strands from "@/components/Strands";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

interface BulbulOrbProps {
  state?: OrbState;
  size?: number;
  className?: string;
  onClick?: () => void;
  ariaLabel?: string;
  interactive?: boolean;
  lightMode?: boolean;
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
  idle: {
    colors: [
      "#123524",
      "#1f6e4a",
      "#52b788",
      "#bce3c6",
      "#a7b86e",
      "#e9c46a",
      "#2a9d8f",
    ],
    energy: 0.48,
    speed: 0.85,
    amplitude: 0.9,
    waviness: 0.95,
    listening: false,
  },
  listening: {
    colors: [
      "#123524",
      "#2d936c",
      "#52b788",
      "#d8f3dc",
      "#f4a261",
      "#e76f51",
      "#1b4332",
    ],
    energy: 0.88,
    speed: 1.35,
    amplitude: 1.25,
    waviness: 1.25,
    listening: true,
  },
  thinking: {
    colors: [
      "#123524",
      "#3a5a40",
      "#588157",
      "#dad7cd",
      "#5e548e",
      "#9f86c0",
      "#1f6e4a",
    ],
    energy: 0.78,
    speed: 1.8,
    amplitude: 1.05,
    waviness: 1.4,
    listening: false,
  },
  speaking: {
    colors: [
      "#123524",
      "#1f6e4a",
      "#a7b86e",
      "#fbe89c",
      "#f4a261",
      "#52b788",
      "#2a9d8f",
    ],
    energy: 0.85,
    speed: 1.25,
    amplitude: 1.2,
    waviness: 1.15,
    listening: true,
  },
};

export function BulbulOrb({
  state = "idle",
  size = 200,
  className = "",
  onClick,
  ariaLabel = "Echo voice strands",
  interactive = true,
  lightMode = true,
}: BulbulOrbProps) {
  const cfg = STATE_CONFIG[state];

  const inner = (
    <div
      className={`relative overflow-hidden rounded-full ${className}`}
      style={{ width: size, height: size }}
    >
      <Strands
        colors={cfg.colors}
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
        energy={cfg.energy}
        listening={cfg.listening}
        interactive={interactive}
        clickPulse={true}
        lightMode={lightMode}
      />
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
