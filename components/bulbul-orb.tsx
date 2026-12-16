"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Mic, Sparkles, Volume2 } from "lucide-react";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

interface BulbulOrbProps {
  state?: OrbState;
  size?: number;
  className?: string;
  onClick?: () => void;
  ariaLabel?: string;
  showIcon?: boolean;
  interactive?: boolean;
}

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uSpeed;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying float vNoise;

  // Lightweight 3D organic wave displacement
  float organicWave(vec3 p, float t) {
    float w1 = sin(p.x * 2.6 + t * 1.4) * cos(p.y * 2.4 - t * 1.1) * sin(p.z * 2.8 + t * 0.9);
    float w2 = sin(p.y * 4.2 - t * 2.1 + p.z * 3.1) * 0.45;
    float w3 = cos(p.x * 5.5 + t * 2.6 - p.y * 3.7) * 0.22;
    return (w1 + w2 + w3) * 0.5;
  }

  void main() {
    float t = uTime * uSpeed;
    float n = organicWave(position, t);
    vNoise = n;

    vec3 displaced = position + normal * (n * uIntensity);
    vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
    vViewPos = -mvPosition.xyz;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;
  uniform float uGlow;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying float vNoise;

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 viewDir = normalize(vViewPos);
    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.2);

    float mixAB = smoothstep(-0.45, 0.55, vNoise + sin(uTime * 0.7 + normal.y * 2.0) * 0.25);
    vec3 baseCol = mix(uColorA, uColorB, mixAB);
    vec3 finalCol = mix(baseCol, uColorC, clamp(fresnel * 1.15, 0.0, 1.0));

    // Inner luminous core + crisp rim
    float core = max(dot(normal, viewDir), 0.0);
    finalCol += uColorC * fresnel * uGlow;
    finalCol += uColorA * pow(core, 3.0) * 0.18;

    float alpha = clamp(0.78 + fresnel * 0.22, 0.0, 1.0);
    gl_FragColor = vec4(finalCol, alpha);
  }
`;

const STATE_PRESETS: Record<
  OrbState,
  {
    colorA: string;
    colorB: string;
    colorC: string;
    intensity: number;
    speed: number;
    glow: number;
    particleScale: number;
  }
> = {
  idle: {
    colorA: "#14b8a6", // teal/emerald
    colorB: "#6366f1", // indigo
    colorC: "#ff8a3d", // warm saffron rim
    intensity: 0.09,
    speed: 0.75,
    glow: 0.55,
    particleScale: 1.0,
  },
  listening: {
    colorA: "#2dd4bf", // bright emerald-cyan
    colorB: "#ff8a3d", // saffron
    colorC: "#ff4d8d", // coral-magenta
    intensity: 0.22,
    speed: 1.65,
    glow: 0.95,
    particleScale: 1.24,
  },
  thinking: {
    colorA: "#7c5cff", // electric violet
    colorB: "#38bdf8", // sky cyan
    colorC: "#ffb067", // warm amber
    intensity: 0.17,
    speed: 2.35,
    glow: 0.85,
    particleScale: 1.12,
  },
  speaking: {
    colorA: "#ff8a3d", // saffron
    colorB: "#ff4d8d", // coral
    colorC: "#2dd4bf", // emerald highlight
    intensity: 0.2,
    speed: 1.45,
    glow: 0.9,
    particleScale: 1.18,
  },
};

export function BulbulOrb({
  state = "idle",
  size = 180,
  className = "",
  onClick,
  ariaLabel = "Echo voice orb",
  showIcon = false,
  interactive = true,
}: BulbulOrbProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<OrbState>(state);
  const pointerRef = useRef({ x: 0, y: 0, hovered: false });
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(size, size);
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.z = 3.35;

    const preset = STATE_PRESETS[stateRef.current];
    const uniforms = {
      uTime: { value: 0 },
      uIntensity: { value: preset.intensity },
      uSpeed: { value: preset.speed },
      uGlow: { value: preset.glow },
      uColorA: { value: new THREE.Color(preset.colorA) },
      uColorB: { value: new THREE.Color(preset.colorB) },
      uColorC: { value: new THREE.Color(preset.colorC) },
    };

    const sphereGeo = new THREE.IcosahedronGeometry(1.0, 5);
    const sphereMat = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms,
      transparent: true,
    });
    const sphere = new THREE.Mesh(sphereGeo, sphereMat);
    scene.add(sphere);

    // Orbiting luminous particle halo
    const particleCount = 180;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    const palette = [
      new THREE.Color("#2dd4bf"),
      new THREE.Color("#ff8a3d"),
      new THREE.Color("#7c5cff"),
      new THREE.Color("#ff4d8d"),
    ];

    for (let i = 0; i < particleCount; i++) {
      const theta = (i / particleCount) * Math.PI * 2 + (i % 5) * 0.3;
      const phi = Math.acos(2 * ((i * 0.61803398875) % 1) - 1);
      const radius = 1.24 + (i % 7) * 0.045;
      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = radius * Math.cos(phi);

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3),
    );
    particleGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const particleMat = new THREE.PointsMaterial({
      size: 0.045,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    const targetColorA = new THREE.Color();
    const targetColorB = new THREE.Color();
    const targetColorC = new THREE.Color();
    const clock = new THREE.Clock();
    let rafId = 0;
    let currentScale = 1.0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      uniforms.uTime.value += dt;

      const target = STATE_PRESETS[stateRef.current];
      const lerpFactor = Math.min(1, dt * 4.5);

      uniforms.uIntensity.value +=
        (target.intensity - uniforms.uIntensity.value) * lerpFactor;
      uniforms.uSpeed.value +=
        (target.speed - uniforms.uSpeed.value) * lerpFactor;
      uniforms.uGlow.value += (target.glow - uniforms.uGlow.value) * lerpFactor;

      targetColorA.set(target.colorA);
      targetColorB.set(target.colorB);
      targetColorC.set(target.colorC);
      uniforms.uColorA.value.lerp(targetColorA, lerpFactor);
      uniforms.uColorB.value.lerp(targetColorB, lerpFactor);
      uniforms.uColorC.value.lerp(targetColorC, lerpFactor);

      // Gentle pointer tilt + continuous rotation
      const targetRotY =
        uniforms.uTime.value * 0.28 + pointerRef.current.x * 0.45;
      const targetRotX =
        Math.sin(uniforms.uTime.value * 0.4) * 0.12 +
        pointerRef.current.y * 0.35;
      sphere.rotation.y += (targetRotY - sphere.rotation.y) * 0.08;
      sphere.rotation.x += (targetRotX - sphere.rotation.x) * 0.08;

      particles.rotation.y = -uniforms.uTime.value * (0.18 * target.speed);
      particles.rotation.z = uniforms.uTime.value * 0.09;

      const desiredScale =
        target.particleScale + (pointerRef.current.hovered ? 0.06 : 0);
      currentScale += (desiredScale - currentScale) * lerpFactor;
      particles.scale.setScalar(currentScale);

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      sphereGeo.dispose();
      sphereMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [size]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    pointerRef.current = { x: nx, y: ny, hovered: true };
  };

  const handlePointerLeave = () => {
    pointerRef.current = { x: 0, y: 0, hovered: false };
  };

  const Icon =
    state === "thinking" ? Sparkles : state === "speaking" ? Volume2 : Mic;

  const content = (
    <div
      className={`bulbul-orb-wrap state-${state} ${className}`}
      style={{ width: size, height: size }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      {/* Ambient outer halo */}
      <span className="bulbul-orb-halo" aria-hidden="true" />
      <span className="bulbul-orb-ring" aria-hidden="true" />

      {webglFailed ? (
        <div className="bulbul-orb-fallback" aria-hidden="true" />
      ) : (
        <div
          ref={containerRef}
          className="bulbul-orb-canvas"
          aria-hidden="true"
        />
      )}

      {showIcon && (
        <span className="bulbul-orb-icon" aria-hidden="true">
          <Icon size={Math.max(20, Math.round(size * 0.17))} strokeWidth={2.2} />
        </span>
      )}
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className="group relative inline-grid place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        {content}
      </button>
    );
  }

  return content;
}
