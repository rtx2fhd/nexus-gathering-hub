import { useSyncExternalStore } from "react";

export type Lang = "ar" | "en";
export type Theme = "nexus" | "dark" | "white" | "glass";
export type Prefs = { lang: Lang; theme: Theme; glassOpacity: number; glassBlur: number; glassBackgroundOpacity: number };

export const THEMES: Theme[] = ["nexus", "dark", "white", "glass"];
export const GLASS_DEFAULTS = { opacity: 22, blur: 8, backgroundOpacity: 55 } as const;
const DEFAULT: Prefs = {
  lang: "ar",
  theme: "nexus",
  glassOpacity: GLASS_DEFAULTS.opacity,
  glassBlur: GLASS_DEFAULTS.blur,
  glassBackgroundOpacity: GLASS_DEFAULTS.backgroundOpacity,
};
const KEY = "nexus.prefs";

let state: Prefs = DEFAULT;
const listeners = new Set<() => void>();
let glassBackgroundUrl: string | null = null;

const GLASS_DB = "nexus-glass";
const GLASS_STORE = "background";
const GLASS_IMAGE_MAX_BYTES = 100 * 1024 * 1024;
const GLASS_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
  "image/svg+xml",
  "image/bmp",
  "image/x-icon",
]);

function openGlassDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(GLASS_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(GLASS_STORE)) db.createObjectStore(GLASS_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readGlassBackground(): Promise<{ blob: Blob; name: string } | null> {
  const db = await openGlassDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(GLASS_STORE, "readonly").objectStore(GLASS_STORE).get("custom");
    request.onsuccess = () => {
      db.close();
      resolve(request.result ?? null);
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

async function writeGlassBackground(record: { blob: Blob; name: string }) {
  const db = await openGlassDb();
  return new Promise<void>((resolve, reject) => {
    const request = db.transaction(GLASS_STORE, "readwrite").objectStore(GLASS_STORE).put(record, "custom");
    request.onsuccess = () => {
      db.close();
      resolve();
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

async function deleteGlassBackgroundRecord() {
  const db = await openGlassDb();
  return new Promise<void>((resolve, reject) => {
    const request = db.transaction(GLASS_STORE, "readwrite").objectStore(GLASS_STORE).delete("custom");
    request.onsuccess = () => {
      db.close();
      resolve();
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

function applyGlassBackgroundUrl(url: string | null) {
  if (typeof document === "undefined") return;
  if (url) document.documentElement.style.setProperty("--glass-background-image", `url("${url}")`);
  else document.documentElement.style.removeProperty("--glass-background-image");
}

export async function loadGlassBackground() {
  if (typeof document === "undefined") return null;
  try {
    const record = await readGlassBackground();
    if (!record) return null;
    if (glassBackgroundUrl) URL.revokeObjectURL(glassBackgroundUrl);
    glassBackgroundUrl = URL.createObjectURL(record.blob);
    applyGlassBackgroundUrl(glassBackgroundUrl);
    return record.name;
  } catch {
    return null;
  }
}

export async function setGlassBackground(file: File): Promise<{ ok: true } | { ok: false; message: "type" | "size" | "save" }> {
  if (file.size > GLASS_IMAGE_MAX_BYTES) return { ok: false, message: "size" };
  const extension = file.name.split(".").pop()?.toLowerCase();
  const acceptedExtension = ["jpg", "jpeg", "png", "webp", "avif", "gif", "svg", "bmp", "ico"].includes(extension ?? "");
  if (!GLASS_IMAGE_TYPES.has(file.type) && !acceptedExtension) return { ok: false, message: "type" };
  try {
    await writeGlassBackground({ blob: file, name: file.name });
    if (glassBackgroundUrl) URL.revokeObjectURL(glassBackgroundUrl);
    glassBackgroundUrl = URL.createObjectURL(file);
    applyGlassBackgroundUrl(glassBackgroundUrl);
    return { ok: true };
  } catch {
    return { ok: false, message: "save" };
  }
}

export async function clearGlassBackground() {
  try {
    await deleteGlassBackgroundRecord();
  } catch {
    return false;
  }
  if (glassBackgroundUrl) URL.revokeObjectURL(glassBackgroundUrl);
  glassBackgroundUrl = null;
  applyGlassBackgroundUrl(null);
  return true;
}

/** Reads whatever was saved; anything unknown falls back to Arabic and the NEXUS theme. */
export function parsePrefs(raw: string | null): Prefs {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<Prefs> | null;
    return {
      lang: v?.lang === "en" ? "en" : "ar",
      theme: THEMES.includes(v?.theme as Theme) ? (v?.theme as Theme) : "nexus",
      glassOpacity: clampGlassValue(v?.glassOpacity, 5, 60, GLASS_DEFAULTS.opacity),
      glassBlur: clampGlassValue(v?.glassBlur, 0, 40, GLASS_DEFAULTS.blur),
      glassBackgroundOpacity: clampGlassValue(v?.glassBackgroundOpacity, 5, 100, GLASS_DEFAULTS.backgroundOpacity),
    };
  } catch {
    return DEFAULT;
  }
}

function clampGlassValue(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function applyGlassStyles(prefs: Prefs) {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty("--glass-opacity", String(prefs.glassOpacity / 100));
  document.documentElement.style.setProperty("--glass-blur", `${prefs.glassBlur}px`);
  document.documentElement.style.setProperty("--glass-background-opacity", String(prefs.glassBackgroundOpacity / 100));
  const backgroundBlur = Math.round((100 - prefs.glassBackgroundOpacity) * 0.28);
  document.documentElement.style.setProperty("--glass-background-blur", `${backgroundBlur}px`);
}

export const getPrefs = () => state;
function apply(next: Prefs, save: boolean) {
  if (
    next.lang === state.lang &&
    next.theme === state.theme &&
    next.glassOpacity === state.glassOpacity &&
    next.glassBlur === state.glassBlur &&
    next.glassBackgroundOpacity === state.glassBackgroundOpacity
  ) return;
  state = next;
  applyGlassStyles(next);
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
  void loadGlassBackground();
}
export const setLang = (lang: Lang) => apply({ ...state, lang }, true);
export const setTheme = (theme: Theme) => apply({ ...state, theme }, true);
export const setGlassOpacity = (glassOpacity: number) => apply({ ...state, glassOpacity: clampGlassValue(glassOpacity, 5, 60, GLASS_DEFAULTS.opacity) }, true);
export const setGlassBlur = (glassBlur: number) => apply({ ...state, glassBlur: clampGlassValue(glassBlur, 0, 40, GLASS_DEFAULTS.blur) }, true);
export const setGlassBackgroundOpacity = (glassBackgroundOpacity: number) =>
  apply(
    { ...state, glassBackgroundOpacity: clampGlassValue(glassBackgroundOpacity, 5, 100, GLASS_DEFAULTS.backgroundOpacity) },
    true,
  );

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** Re-renders the calling component (and everything it renders) when language or theme changes. */
export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, getPrefs, () => DEFAULT);
}
