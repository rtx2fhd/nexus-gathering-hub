import { useSyncExternalStore } from "react";

export type Lang = "ar" | "en";
export type Theme = "nexus" | "dark" | "white" | "glass";
export type Prefs = { lang: Lang; theme: Theme };

export const THEMES: Theme[] = ["nexus", "dark", "white", "glass"];
const DEFAULT: Prefs = { lang: "ar", theme: "nexus" };
const KEY = "nexus.prefs";

let state: Prefs = DEFAULT;
const listeners = new Set<() => void>();

/** Reads whatever was saved; anything unknown falls back to Arabic and the NEXUS theme. */
export function parsePrefs(raw: string | null): Prefs {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<Prefs> | null;
    return {
      lang: v?.lang === "en" ? "en" : "ar",
      theme: THEMES.includes(v?.theme as Theme) ? (v?.theme as Theme) : "nexus",
    };
  } catch {
    return DEFAULT;
  }
}

export const getPrefs = () => state;
function apply(next: Prefs, save: boolean) {
  if (next.lang === state.lang && next.theme === state.theme) return;
  state = next;
  if (save) {
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private mode: the choice still holds until the tab closes.
    }
  }
  listeners.forEach((l) => l());
}
/** Called once in the browser after the first paint, so server and client markup match. */
export function loadPrefs() {
  try {
    apply(parsePrefs(localStorage.getItem(KEY)), false);
  } catch {
    // Storage blocked: keep the defaults.
  }
}
export const setLang = (lang: Lang) => apply({ ...state, lang }, true);
export const setTheme = (theme: Theme) => apply({ ...state, theme }, true);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** Re-renders the calling component (and everything it renders) when language or theme changes. */
export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, getPrefs, () => DEFAULT);
}
