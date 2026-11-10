// Player volume settings: master, music and effects, each 0..1, kept in the browser.

export interface Volumes {
  master: number;
  music: number;
  sfx: number;
}

const KEY = "cm-volume";
const DEFAULTS: Volumes = { master: 0.8, music: 0.7, sfx: 0.8 };

function clamp(n: unknown, fallback: number): number {
  return typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
}

function read(): Volumes {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Volumes> | null;
    if (!raw) return { ...DEFAULTS };
    return { master: clamp(raw.master, DEFAULTS.master), music: clamp(raw.music, DEFAULTS.music), sfx: clamp(raw.sfx, DEFAULTS.sfx) };
  } catch {
    return { ...DEFAULTS };
  }
}

let current = read();
const listeners = new Set<() => void>();

export function volumes(): Volumes {
  return current;
}

export function setVolume(key: keyof Volumes, value: number): void {
  current = { ...current, [key]: clamp(value, current[key]) };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Only a preference.
  }
  for (const fn of listeners) fn();
}

export function onVolumeChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
