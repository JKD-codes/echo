/**
 * @file theme.ts
 * @description Light / dark theme. The choice ("system", "light" or "dark")
 * lives in localStorage; the resolved theme is the `dark` class on <html>,
 * which the CSS tokens in globals.css follow. THEME_SCRIPT runs before
 * first paint so a dark-mode visitor never sees a light flash.
 */

"use client";

import { useCallback, useEffect, useState } from "react";

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const KEY = "echo-theme";
const EVENT = "echo-theme-change";

/** Inlined in <head> by the root layout. Keep in step with apply(). */
export const THEME_SCRIPT = `(function(){try{var m=localStorage.getItem("${KEY}")||"system";var d=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);document.documentElement.style.colorScheme=d?"dark":"light"}catch(e){}})()`;

function readMode(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function resolve(mode: ThemeMode): ResolvedTheme {
  if (mode !== "system") return mode;
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function apply(mode: ThemeMode): ResolvedTheme {
  const theme = resolve(mode);
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  return theme;
}

export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>("system");
  const [theme, setTheme] = useState<ResolvedTheme>("light");

  useEffect(() => {
    const sync = () => {
      const m = readMode();
      setModeState(m);
      setTheme(apply(m));
    };
    sync();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", sync);
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const setMode = useCallback((m: ThemeMode) => {
    try {
      if (m === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, m);
    } catch {
      /* private mode: still switch for this visit */
    }
    apply(m);
    window.dispatchEvent(new Event(EVENT));
  }, []);

  /** Flips between light and dark (leaves "system"). */
  const toggle = useCallback(
    () => setMode(theme === "dark" ? "light" : "dark"),
    [setMode, theme],
  );

  return { mode, theme, setMode, toggle };
}
