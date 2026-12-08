import { hash, Rng } from "./rng";

// The economy's numbers and the sums on them: champion levels and stars (what they cost and what they
// are worth in a fight), chests, free chests, rewarded ads and the VX Shop products. Pure: no store,
// no clock of its own. Imports nothing from match.ts or service.ts, which both use it.

// ---------------------------------------------------------------- levels

export const LEVEL_MAX = 10;
// Health and attack added by each level from 2 to 5, and by each from 6 to 10. Levels 6-10 and stars
// are tuned by tests/balance.test.ts: a team at level 10 with three stars beats level 5 about 75% of the
// time (a few percent of power already decides most fights: +6% wins ~73%).
export const LEVEL_STEP_LOW = 0.06;
export const LEVEL_STEP_HIGH = 0.006;
const LEVEL_LOW_TOP = 5;
const LEVEL_GOLD = [100, 200, 300, 400, 600, 800, 1000, 1300, 1600];
const LEVEL_SHARDS = [0, 0, 0, 0, 5, 10, 15, 20, 30];

function clampLevel(level: number): number {
  return Math.max(1, Math.min(LEVEL_MAX, Math.floor(level)));
}

// What a champion's level multiplies its health and attack by.
export function levelLift(level: number): number {
  const l = clampLevel(level);
  const low = Math.min(l, LEVEL_LOW_TOP) - 1;
  const high = Math.max(0, l - LEVEL_LOW_TOP);
  return 1 + LEVEL_STEP_LOW * low + LEVEL_STEP_HIGH * high;
}

// The price of the next level for a champion at this level (nothing at the top).
export function levelCost(level: number): { gold: number; shards: number } {
  const l = clampLevel(level);
  if (l >= LEVEL_MAX) return { gold: 0, shards: 0 };
  return { gold: LEVEL_GOLD[l - 1], shards: LEVEL_SHARDS[l - 1] };
}

// ---------------------------------------------------------------- stars

export const STAR_MAX = 3;
// Shards for the first, second and third star.
export const STAR_COST = [20, 40, 80];
export const STAR_STAT = 0.01;
export const STAR_SKILL = 0.05;

function clampStars(stars: number): number {
  return Math.max(0, Math.min(STAR_MAX, Math.floor(stars)));
}

export function starLift(stars: number): number {
  return 1 + STAR_STAT * clampStars(stars);
}

export function starSkill(stars: number): number {
  return 1 + STAR_SKILL * clampStars(stars);
}

// Shards of a champion not owned that unlock it.
export const UNLOCK_SHARDS = 30;

// ---------------------------------------------------------------- chests

export type ChestKind = "free" | "normal" | "premium";
export const CHEST_KINDS: ChestKind[] = ["free", "normal", "premium"];

export interface ChestDef {
  gold: [number, number];
  shards: [number, number];
  price: { gold?: number; crystals?: number };
}

export const CHESTS: Record<ChestKind, ChestDef> = {
  free: { gold: [30, 60], shards: [3, 5], price: {} },
  normal: { gold: [100, 200], shards: [6, 10], price: { gold: 500 } },
  premium: { gold: [0, 0], shards: [20, 30], price: { crystals: 100 } },
};

// A premium chest's chance to unlock a champion not owned, and the chest that always does.
export const PREMIUM_UNLOCK_CHANCE = 0.05;
export const PREMIUM_PITY = 30;
export const PREMIUM_BUNDLE = { count: 11, crystals: 1000 };
// The share of a chest's shards that goes to the champion the player aims at.
export const TARGET_SHARE = 0.7;

export interface ChestRoll {
  gold: number;
  shards: Record<string, number>;
  // A champion not owned, unlocked whole (premium chests).
  unlocked?: string;
}

function between(rng: Rng, [lo, hi]: [number, number]): number {
  return lo + rng.int(hi - lo + 1);
}

// One chest: its gold, its shards (the target's share to the target, the rest to one champion drawn
// from `pool`; all to that one when there is no target) and, for a premium chest, perhaps a champion
// from `notOwned`. Answers the pity count after it.
export function rollChest(kind: ChestKind, seed: number, target: string, notOwned: string[], pity: number, pool: string[]): { roll: ChestRoll; pity: number } {
  const def = CHESTS[kind];
  const rng = new Rng(seed);
  const gold = between(rng, def.gold);
  const count = between(rng, def.shards);
  const shards: Record<string, number> = {};
  const toTarget = target ? Math.round(count * TARGET_SHARE) : 0;
  if (toTarget > 0) shards[target] = toTarget;
  const rest = count - toTarget;
  if (rest > 0 && pool.length > 0) {
    const other = pool[rng.int(pool.length)];
    shards[other] = (shards[other] ?? 0) + rest;
  }
  const roll: ChestRoll = { gold, shards };
  let after = pity;
  if (kind === "premium" && notOwned.length > 0) {
    const lucky = rng.next() < PREMIUM_UNLOCK_CHANCE;
    if (lucky || pity + 1 >= PREMIUM_PITY) {
      roll.unlocked = notOwned[rng.int(notOwned.length)];
      after = 0;
    } else after = pity + 1;
  }
  return { roll, pity: after };
}

// The seed of the i-th chest of a bundle opened with one seed.
export function chestSeed(seed: number, i: number): number {
  return hash(seed, i);
}

export interface ChestOdd {
  key: "gold" | "shards" | "targetShare" | "randomShare" | "unlock" | "pity";
  chance: number;
  min?: number;
  max?: number;
}

// What a chest holds and how likely each part is, for the odds screen (made from the numbers above,
// so what is shown is what is rolled).
export function chestOdds(kind: ChestKind): ChestOdd[] {
  const def = CHESTS[kind];
  const out: ChestOdd[] = [];
  if (def.gold[1] > 0) out.push({ key: "gold", chance: 1, min: def.gold[0], max: def.gold[1] });
  out.push({ key: "shards", chance: 1, min: def.shards[0], max: def.shards[1] });
  out.push({ key: "targetShare", chance: TARGET_SHARE });
  out.push({ key: "randomShare", chance: Math.round((1 - TARGET_SHARE) * 100) / 100 });
  if (kind === "premium") {
    out.push({ key: "unlock", chance: PREMIUM_UNLOCK_CHANCE });
    out.push({ key: "pity", chance: 1, max: PREMIUM_PITY });
  }
  return out;
}

// ---------------------------------------------------------------- free chests

export const FREE_CHEST_MS = 4 * 3600_000;
export const FREE_CHEST_CAP = 2;

// `bank` chests were ready at `from`; one more is ready every FREE_CHEST_MS after, up to the cap.
export function freeChests(bank: number, from: number, now: number): { ready: number; nextAt: number } {
  const grown = Math.max(0, Math.floor((now - from) / FREE_CHEST_MS));
  const ready = Math.max(0, Math.min(FREE_CHEST_CAP, bank + grown));
  return { ready, nextAt: ready >= FREE_CHEST_CAP ? 0 : from + (grown + 1) * FREE_CHEST_MS };
}

// The bank counted up to now, keeping the time already waited toward the next chest (none is kept
// when the bank is full: the clock only runs below the cap).
function settled(bank: number, from: number, now: number): { ready: number; from: number } {
  const { ready } = freeChests(bank, from, now);
  if (ready >= FREE_CHEST_CAP) return { ready, from: now };
  const grown = Math.max(0, Math.floor((now - from) / FREE_CHEST_MS));
  return { ready, from: from + grown * FREE_CHEST_MS };
}

// Takes one free chest; null when none is ready.
export function takeFreeChest(bank: number, from: number, now: number): { bank: number; from: number } | null {
  const s = settled(bank, from, now);
  if (s.ready < 1) return null;
  return { bank: s.ready - 1, from: s.from };
}

// Adds one free chest at once (a rewarded ad); null when the bank is full.
export function addFreeChest(bank: number, from: number, now: number): { bank: number; from: number } | null {
  const s = settled(bank, from, now);
  if (s.ready >= FREE_CHEST_CAP) return null;
  return { bank: s.ready + 1, from: s.from };
}

// ---------------------------------------------------------------- days, ads, products

// The day number in Korea (UTC+9): daily limits turn over at Korean midnight.
export function kstDay(now: number): number {
  return Math.floor((now + 9 * 3600_000) / 86_400_000);
}

export type AdKind = "gold2x" | "chestSkip" | "expLife" | "missionReroll";
export const AD_KINDS: AdKind[] = ["gold2x", "chestSkip", "expLife", "missionReroll"];
export const AD_DAILY: Record<AdKind, number> = { gold2x: 10, chestSkip: 4, expLife: 3, missionReroll: 1 };

// What the ad verifier's reply means for a claim: true pays, false refuses, "pending" asks again, null
// (the verifier itself failing) falls back to the daily caps. A 4xx is a request id it does not know,
// so a made-up id is refused rather than paid.
export function adVerdict(httpStatus: number, status: unknown): boolean | "pending" | null {
  if (httpStatus === 202 || status === "pending") return "pending";
  if (httpStatus === 200) return status === "verified";
  if (httpStatus >= 400 && httpStatus < 500) return false;
  return null;
}

export type ProductId = "crystal_s" | "crystal_m" | "crystal_l" | "first_pack";
export const PRODUCT_IDS: ProductId[] = ["crystal_s", "crystal_m", "crystal_l", "first_pack"];
export const PRODUCTS: Record<ProductId, { crystals: number; premiumChests?: number; once?: true }> = {
  crystal_s: { crystals: 100 },
  crystal_m: { crystals: 500 },
  crystal_l: { crystals: 1000 },
  first_pack: { crystals: 300, premiumChests: 3, once: true },
};
