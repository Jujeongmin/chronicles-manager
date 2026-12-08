import { hash, hashText, Rng } from "./rng";

// Daily content: three missions a day (Korean day, see kstDay in economy.ts) and a seven-day
// attendance cycle. Pure: the day number and the stored values come in, new values go out. Paid out
// by service.ts. Design: docs/superpowers/specs/2026-12-08-monetization-volume-design.md section 15.

export type MissionKey = "rankedPlay" | "rankedWin" | "expClear" | "playAny" | "chestOpen" | "grow";
export const MISSION_KEYS: MissionKey[] = ["rankedPlay", "rankedWin", "expClear", "playAny", "chestOpen", "grow"];
export const MISSION_DEFS: Record<MissionKey, { target: number }> = {
  rankedPlay: { target: 2 },
  rankedWin: { target: 1 },
  expClear: { target: 3 },
  playAny: { target: 3 },
  chestOpen: { target: 2 },
  grow: { target: 1 },
};
export const MISSIONS_PER_DAY = 3;
export const MISSION_REWARD = { gold: 60, crystals: 5 };

export interface Mission {
  key: MissionKey;
  // Progress, up to the target.
  n: number;
  claimed: boolean;
}

function isKey(value: unknown): value is MissionKey {
  return typeof value === "string" && MISSION_KEYS.includes(value as MissionKey);
}

// Draws `count` keys not in `taken`.
function draw(rng: Rng, count: number, taken: MissionKey[]): MissionKey[] {
  const pool = MISSION_KEYS.filter((k) => !taken.includes(k));
  const out: MissionKey[] = [];
  while (out.length < count && pool.length > 0) out.push(pool.splice(rng.int(pool.length), 1)[0]);
  return out;
}

function clean(raw: unknown): Mission[] | null {
  if (!Array.isArray(raw) || raw.length !== MISSIONS_PER_DAY) return null;
  const out: Mission[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") return null;
    const r = m as Record<string, unknown>;
    if (!isKey(r.key)) return null;
    const n = typeof r.n === "number" && Number.isFinite(r.n) ? Math.max(0, Math.min(MISSION_DEFS[r.key].target, Math.floor(r.n))) : 0;
    out.push({ key: r.key, n, claimed: r.claimed === true });
  }
  if (new Set(out.map((m) => m.key)).size !== out.length) return null;
  return out;
}

// Today's missions: the stored ones when they are today's, else a new draw from the account and day.
export function missionsOf(stored: unknown, storedDay: number, today: number, account: string): Mission[] {
  if (storedDay === today) {
    const kept = clean(stored);
    if (kept) return kept;
  }
  const rng = new Rng(hash(today, hashText(account)));
  return draw(rng, MISSIONS_PER_DAY, []).map((key) => ({ key, n: 0, claimed: false }));
}

// Counts `amount` toward the mission with this key, if it is on the list and not yet claimed.
export function bumpMission(list: Mission[], key: MissionKey, amount: number): Mission[] {
  return list.map((m) => (m.key === key && !m.claimed ? { ...m, n: Math.min(MISSION_DEFS[key].target, m.n + Math.max(0, amount)) } : { ...m }));
}

export function missionDone(m: Mission): boolean {
  return m.n >= MISSION_DEFS[m.key].target;
}

// Swaps the mission at `index` (not yet claimed) for one not on the list, from zero; null when it
// cannot be swapped.
export function rerollMission(list: Mission[], index: number, seed: number): Mission[] | null {
  if (!Number.isInteger(index) || index < 0 || index >= list.length || list[index].claimed) return null;
  const [key] = draw(new Rng(seed), 1, list.map((m) => m.key));
  if (!key) return null;
  return list.map((m, i) => (i === index ? { key, n: 0, claimed: false } : { ...m }));
}

// ---------------------------------------------------------------- attendance

export interface AttendanceReward {
  gold?: number;
  crystals?: number;
  // A normal chest opened on the spot.
  chest?: true;
}

export const ATTENDANCE: AttendanceReward[] = [{ gold: 100 }, { chest: true }, { gold: 150 }, { chest: true }, { gold: 200 }, { chest: true }, { crystals: 50 }];

// Which of the seven days is next (by days claimed, not in a row) and whether today's is still to take.
export function attendanceOf(lastDay: number, claimed: number, today: number): { step: number; ready: boolean } {
  return { step: Math.max(0, Math.floor(claimed)) % ATTENDANCE.length, ready: lastDay !== today };
}
