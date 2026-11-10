import { BOARD_SLOTS, type Piece, type Team } from "./battle";
import { Rng, hash } from "./rng";
import { UNITS, unitDef, type UnitDef } from "./units";

// One run: buy, merge and place between fights. Pure, so the client can answer each tap at once and
// the server can check the same list of actions afterwards.

export const WINS_TO_FINISH = 10;
export const LOSSES_TO_FINISH = 3;
export const ROUND_GOLD = 10;
export const UNIT_COST = 3;
export const REROLL_COST = 1;
export const SELL_VALUE = 1;
export const SHOP_SLOTS = 5;
export const BENCH_SLOTS = 4;
export const MAX_ACTIONS = 300;

export class RuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleError";
  }
}

export interface RunState {
  id: string;
  seed: number;
  nonce: number;
  round: number;
  wins: number;
  losses: number;
  gold: number;
  shop: (string | null)[];
  board: Team;
  bench: (Piece | null)[];
}

export type Place = { zone: "board" | "bench"; i: number };

export type Action =
  | { t: "buy"; slot: number }
  | { t: "reroll" }
  | { t: "sell"; from: Place }
  | { t: "move"; from: Place; to: Place };

export function boardCap(round: number): number {
  if (round <= 2) return 3;
  if (round <= 4) return 4;
  if (round <= 6) return 5;
  return BOARD_SLOTS;
}

// Chances of tier 1, 2 and 3 (out of 100) by round.
export function tierOdds(round: number): [number, number, number] {
  if (round <= 2) return [100, 0, 0];
  if (round <= 4) return [75, 25, 0];
  if (round <= 6) return [55, 35, 10];
  return [35, 40, 25];
}

const BY_TIER: Record<number, UnitDef[]> = {
  1: UNITS.filter((u) => u.tier === 1),
  2: UNITS.filter((u) => u.tier === 2),
  3: UNITS.filter((u) => u.tier === 3),
};

export function rollUnit(rng: Rng, round: number): UnitDef {
  const [one, two] = tierOdds(round);
  const roll = rng.int(100);
  const list = BY_TIER[roll < one ? 1 : roll < one + two ? 2 : 3];
  return list[rng.int(list.length)];
}

function rollShop(state: RunState): RunState {
  const rng = new Rng(hash(state.seed, state.nonce));
  const shop: string[] = [];
  for (let i = 0; i < SHOP_SLOTS; i++) shop.push(rollUnit(rng, state.round).id);
  return { ...state, nonce: state.nonce + 1, shop };
}

export function newRun(id: string, seed: number): RunState {
  return rollShop({
    id, seed, nonce: 0, round: 1, wins: 0, losses: 0, gold: ROUND_GOLD, shop: [],
    board: new Array<Piece | null>(BOARD_SLOTS).fill(null),
    bench: new Array<Piece | null>(BENCH_SLOTS).fill(null),
  });
}

export function nextRound(state: RunState, won: boolean): RunState {
  return rollShop({
    ...state,
    round: state.round + 1,
    wins: state.wins + (won ? 1 : 0),
    losses: state.losses + (won ? 0 : 1),
    gold: ROUND_GOLD,
  });
}

export function isFinished(state: { wins: number; losses: number }): boolean {
  return state.wins >= WINS_TO_FINISH || state.losses >= LOSSES_TO_FINISH;
}

export function boardCount(board: Team): number {
  return board.reduce((n, p) => (p ? n + 1 : n), 0);
}

function validPlace(place: Place): boolean {
  if (!place || (place.zone !== "board" && place.zone !== "bench") || !Number.isInteger(place.i) || place.i < 0) return false;
  return place.i < (place.zone === "board" ? BOARD_SLOTS : BENCH_SLOTS);
}

function read(state: RunState, place: Place): Piece | null {
  return (place.zone === "board" ? state.board : state.bench)[place.i] ?? null;
}

function written(state: RunState, place: Place, piece: Piece | null): RunState {
  const key = place.zone === "board" ? "board" : "bench";
  const next = state[key].slice();
  next[place.i] = piece;
  return { ...state, [key]: next };
}

function allPlaces(): Place[] {
  const out: Place[] = [];
  for (let i = 0; i < BOARD_SLOTS; i++) out.push({ zone: "board", i });
  for (let i = 0; i < BENCH_SLOTS; i++) out.push({ zone: "bench", i });
  return out;
}

// Three of a kind and star become one of the next star, on the board if any of them was there.
function merged(state: RunState): RunState {
  let current = state;
  for (;;) {
    const groups = new Map<string, Place[]>();
    for (const place of allPlaces()) {
      const p = read(current, place);
      if (!p || p.star >= 3) continue;
      const key = `${p.id}:${p.star}`;
      groups.set(key, [...(groups.get(key) ?? []), place]);
    }
    const trio = [...groups.values()].find((g) => g.length >= 3);
    if (!trio) return current;
    const three = trio.slice(0, 3);
    const first = read(current, three[0]) as Piece;
    for (const place of three) current = written(current, place, null);
    current = written(current, three[0], { id: first.id, star: first.star + 1 });
  }
}

function wouldMerge(state: RunState, id: string): boolean {
  let same = 0;
  for (const place of allPlaces()) {
    const p = read(state, place);
    if (p && p.id === id && p.star === 1) same++;
  }
  return same >= 2;
}

// Applies one action; throws RuleError if it is not allowed.
export function applyAction(state: RunState, action: Action): RunState {
  switch (action?.t) {
    case "buy": {
      const id = Number.isInteger(action.slot) ? state.shop[action.slot] : undefined;
      if (!id || !unitDef(id)) throw new RuleError("빈 칸입니다");
      if (state.gold < UNIT_COST) throw new RuleError("골드가 부족합니다");
      const shop = state.shop.slice();
      shop[action.slot] = null;
      const paid = { ...state, shop, gold: state.gold - UNIT_COST };
      const free = state.bench.findIndex((p) => !p);
      if (free >= 0) return merged(written(paid, { zone: "bench", i: free }, { id, star: 1 }));
      const openBoard = state.board.findIndex((p) => !p);
      if (openBoard >= 0 && boardCount(state.board) < boardCap(state.round)) {
        return merged(written(paid, { zone: "board", i: openBoard }, { id, star: 1 }));
      }
      if (!wouldMerge(state, id)) throw new RuleError("빈자리가 없습니다");
      // Every seat is taken but this one completes a trio: it lands on one of the two it joins.
      const place = allPlaces().find((at) => read(state, at)?.id === id && read(state, at)?.star === 1) as Place;
      const others = allPlaces().filter((at) => read(state, at)?.id === id && read(state, at)?.star === 1).slice(0, 2);
      let next = paid;
      for (const at of others) next = written(next, at, null);
      return merged(written(next, place, { id, star: 2 }));
    }
    case "reroll": {
      if (state.gold < REROLL_COST) throw new RuleError("골드가 부족합니다");
      return rollShop({ ...state, gold: state.gold - REROLL_COST });
    }
    case "sell": {
      if (!validPlace(action.from) || !read(state, action.from)) throw new RuleError("판매할 유닛이 없습니다");
      return { ...written(state, action.from, null), gold: state.gold + SELL_VALUE };
    }
    case "move": {
      if (!validPlace(action.from) || !validPlace(action.to)) throw new RuleError("잘못된 위치입니다");
      const moving = read(state, action.from);
      if (!moving) throw new RuleError("옮길 유닛이 없습니다");
      const there = read(state, action.to);
      const entersBoard = action.from.zone === "bench" && action.to.zone === "board" && !there;
      if (entersBoard && boardCount(state.board) >= boardCap(state.round)) throw new RuleError(`이번 라운드는 ${boardCap(state.round)}명까지 출전합니다`);
      return written(written(state, action.from, there), action.to, moving);
    }
    default:
      throw new RuleError("알 수 없는 행동입니다");
  }
}

// Rating change at the end of a run, by wins.
const RATING_DELTA = [-30, -24, -18, -12, -6, 0, 8, 16, 24, 32, 50];

export function ratingDelta(wins: number): number {
  return RATING_DELTA[Math.max(0, Math.min(RATING_DELTA.length - 1, wins))];
}
