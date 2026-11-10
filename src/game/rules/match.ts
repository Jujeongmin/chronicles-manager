import { BOARD_COLS, BOARD_SLOTS, simulate, type Piece, type Team } from "./battle";
import { COMPONENTS, equip, MAX_ITEMS, type Component } from "./items";
import { Rng, hash, hashText } from "./rng";
import { MELEE_REACH, POOL_COPIES, UNITS, sellValue, unitDef, type Cost, type UnitDef } from "./units";

// One 4-player match from lobby to the last one standing. Pure functions over plain data: the server
// keeps a MatchState in the room and runs these on every tick and player call; the offline practice
// runs the very same functions in the browser. Time is always passed in, randomness always seeded.

export const MAX_PLAYERS = 4;
export const START_HP = 100;
export const BENCH_SLOTS = 8;
export const SHOP_SLOTS = 5;
export const MAX_LEVEL = 9;
export const XP_COST = 4;
export const XP_PER_BUY = 4;
export const REROLL_COST = 2;
export const MAX_INVENTORY = 10;
export const LOBBY_MS = 15_000;
export const SHOP_MS = 30_000;
export const FIRST_SHOP_MS = 20_000;
// A battle phase lasts as long as its longest fight plays, plus a pause to read the outcome.
export const BATTLE_PAD_MS = 3_500;
// The two teams stand facing each other this long before a fight starts moving.
export const BATTLE_HOLD_MS = 1_600;
export const MAX_BATTLE_MS = 32_000;
// Monster rounds: everyone fights monsters and earns item components.
export const PVE_ROUNDS = [1, 2, 3, 9, 15, 21, 27];

// Experience needed to go from level n to n+1 (index n).
const XP_TO_NEXT = [0, 2, 2, 6, 10, 20, 36, 56, 80];

// Shop odds (percent) of cost 1..5 by level.
const SHOP_ODDS: number[][] = [
  [100, 0, 0, 0, 0],
  [100, 0, 0, 0, 0],
  [100, 0, 0, 0, 0],
  [75, 25, 0, 0, 0],
  [55, 30, 15, 0, 0],
  [45, 33, 20, 2, 0],
  [30, 40, 25, 5, 0],
  [19, 30, 35, 15, 1],
  [18, 25, 32, 22, 3],
  [10, 20, 25, 35, 10],
];

export type Phase = "lobby" | "shop" | "battle" | "over";

export interface PlayerState {
  id: string;
  name: string;
  bot: boolean;
  // A human who left: a bot plays their seat from then on.
  gone: boolean;
  ready: boolean;
  hp: number;
  gold: number;
  level: number;
  xp: number;
  shop: (string | null)[];
  locked: boolean;
  board: Team;
  bench: (Piece | null)[];
  items: string[];
  // Positive: wins in a row; negative: losses in a row.
  streak: number;
  // 0 while alive, else the final place (1 = winner).
  place: number;
  nonce: number;
  lastFoe: string | null;
  // Round 1: the three units offered to pick one from (empty once picked).
  offer: string[];
}

export interface Fight {
  a: string;
  // Opponent player id, "pve" for monsters.
  b: string;
  // b's board fights as a copy and takes no damage (an odd player out).
  ghost: boolean;
  seed: number;
  left: Team;
  right: Team;
  winner: 0 | 1;
  ticks: number;
  // Damage the loser takes (0 for monster wins).
  damage: number;
  drops: string[];
}

export interface MatchState {
  id: string;
  seed: number;
  phase: Phase;
  round: number;
  endsAt: number;
  players: PlayerState[];
  pool: Record<string, number>;
  fights: Fight[];
  // Places already turned into rank points, so a retry cannot pay twice.
  settled: boolean;
  // Raised by the server on every save, so a client can tell an older copy from a newer one.
  rev?: number;
}

export type Place = { zone: "board" | "bench"; i: number };

export type Action =
  | { t: "buy"; slot: number; to?: Place }
  | { t: "reroll" }
  | { t: "xp" }
  | { t: "lock" }
  | { t: "sell"; from: Place }
  | { t: "move"; from: Place; to: Place }
  | { t: "equip"; item: number; to: Place }
  | { t: "pick"; i: number }
  | { t: "ready" };

export class RuleError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "RuleError";
  }
}

export const BOT_NAMES = ["Rune Raven", "Frost Wolf", "Ember Fox", "Iron Boar", "Mist Wisp", "Jade Golem", "Storm Ogre", "Ash Lizard"];

// ---------------------------------------------------------------- setup

export function newMatch(id: string, seed: number, now: number): MatchState {
  const pool: Record<string, number> = {};
  for (const def of UNITS) pool[def.id] = POOL_COPIES[def.cost];
  return { id, seed: seed >>> 0, phase: "lobby", round: 0, endsAt: now + LOBBY_MS, players: [], pool, fights: [], settled: false };
}

function blankPlayer(id: string, name: string, bot: boolean): PlayerState {
  return {
    id, name, bot, gone: false, ready: false, hp: START_HP, gold: 0, level: 1, xp: 0,
    shop: new Array<string | null>(SHOP_SLOTS).fill(null), locked: false,
    board: new Array<Piece | null>(BOARD_SLOTS).fill(null),
    bench: new Array<Piece | null>(BENCH_SLOTS).fill(null),
    items: [], streak: 0, place: 0, nonce: 0, lastFoe: null, offer: [],
  };
}

export function humans(m: MatchState): PlayerState[] {
  return m.players.filter((p) => !p.bot);
}

export function alive(m: MatchState): PlayerState[] {
  return m.players.filter((p) => p.place === 0);
}

export function player(m: MatchState, id: string): PlayerState | undefined {
  return m.players.find((p) => p.id === id);
}

// Joins the lobby. Answers false when the lobby is full or the match already began.
export function join(m: MatchState, id: string, name: string): boolean {
  if (player(m, id)) return true;
  if (m.phase !== "lobby" || m.players.length >= MAX_PLAYERS) return false;
  m.players.push(blankPlayer(id, name, false));
  return true;
}

// A human leaving: out of the lobby entirely, or handed to a bot mid-match.
export function leave(m: MatchState, id: string): void {
  const p = player(m, id);
  if (!p) return;
  if (m.phase === "lobby") {
    m.players = m.players.filter((q) => q.id !== id);
    return;
  }
  p.gone = true;
  p.ready = true;
}

// Leaving a running match on purpose: out at once, in the worst place still open.
export function forfeit(m: MatchState, id: string): void {
  const p = player(m, id);
  if (!p) return;
  if (m.phase === "lobby") {
    leave(m, id);
    return;
  }
  p.gone = true;
  if (p.place !== 0 || m.phase === "over") return;
  eliminate(m, p);
  if (alive(m).length <= 1) finish(m);
}

function eliminate(m: MatchState, p: PlayerState): void {
  p.place = alive(m).length;
  p.hp = 0;
  for (const q of [...p.board, ...p.bench]) if (q) returnToPool(m, q.id, copiesOf(q.star));
  for (const id of p.shop) if (id) returnToPool(m, id, 1);
  p.board = p.board.map(() => null);
  p.bench = p.bench.map(() => null);
  p.shop = p.shop.map(() => null);
}

// Takes offer `i` onto the board; the other offers go back to the pool.
function pick(m: MatchState, p: PlayerState, i: number): void {
  if (p.offer.length === 0) return;
  const index = Math.max(0, Math.min(p.offer.length - 1, Number.isInteger(i) ? i : 0));
  p.offer.forEach((id, k) => {
    if (k !== index) returnToPool(m, id, 1);
  });
  const def = unitDef(p.offer[index]);
  p.offer = [];
  if (!def) return;
  const seat = seatFor(p, def) ?? 0;
  p.board[seat] = { id: def.id, star: 1, items: [] };
}

function start(m: MatchState, now: number): void {
  const rng = new Rng(hash(m.seed, 17));
  let n = 0;
  while (m.players.length < MAX_PLAYERS) {
    const name = BOT_NAMES[(rng.int(BOT_NAMES.length) + n) % BOT_NAMES.length];
    if (m.players.some((p) => p.name === name)) {
      n++;
      continue;
    }
    m.players.push(blankPlayer(`bot:${m.players.length}`, name, true));
  }
  // The opening draft: everyone picks one of three units (two cheap, one 2-cost) to start with.
  for (const p of m.players) {
    const rng = new Rng(hash(m.seed, hashText(p.id)));
    p.offer = [];
    for (const level of [1, 1, 4]) {
      for (let tries = 0; tries < 12; tries++) {
        const def = drawUnit(m, rng, level);
        if (!def) break;
        if (!p.offer.includes(def.id)) {
          p.offer.push(def.id);
          break;
        }
        returnToPool(m, def.id, 1);
      }
    }
    if (p.bot) pick(m, p, rng.int(p.offer.length));
  }
  m.round = 0;
  beginShop(m, now);
}

// ---------------------------------------------------------------- shop

export function boardCap(p: PlayerState): number {
  return p.level;
}

export function boardCount(board: Team): number {
  return board.reduce((n, q) => (q ? n + 1 : n), 0);
}

export function xpToNext(level: number): number {
  return level >= MAX_LEVEL ? 0 : XP_TO_NEXT[level];
}

export function shopOdds(level: number): number[] {
  return SHOP_ODDS[Math.max(1, Math.min(MAX_LEVEL, level))];
}

function addXp(p: PlayerState, amount: number): void {
  p.xp += amount;
  while (p.level < MAX_LEVEL && p.xp >= XP_TO_NEXT[p.level]) {
    p.xp -= XP_TO_NEXT[p.level];
    p.level++;
  }
  if (p.level >= MAX_LEVEL) p.xp = 0;
}

// Draws one unit of a cost rolled from the odds, weighted by copies left; falls back to cheaper costs.
function drawUnit(m: MatchState, rng: Rng, level: number): UnitDef | null {
  const odds = shopOdds(level);
  const roll = rng.int(100);
  let cost = 1;
  for (let acc = 0, c = 0; c < 5; c++) {
    acc += odds[c];
    if (roll < acc) {
      cost = c + 1;
      break;
    }
  }
  for (let c = cost; c >= 1; c--) {
    const options = UNITS.filter((d) => d.cost === c && (m.pool[d.id] ?? 0) > 0);
    const total = options.reduce((n, d) => n + m.pool[d.id], 0);
    if (total === 0) continue;
    let pick = rng.int(total);
    for (const d of options) {
      pick -= m.pool[d.id];
      if (pick < 0) {
        m.pool[d.id]--;
        return d;
      }
    }
  }
  return null;
}

function returnToPool(m: MatchState, id: string, copies: number): void {
  if (unitDef(id)) m.pool[id] = (m.pool[id] ?? 0) + copies;
}

function copiesOf(star: number): number {
  return star >= 3 ? 9 : star === 2 ? 3 : 1;
}

function rollShop(m: MatchState, p: PlayerState): void {
  for (const id of p.shop) if (id) returnToPool(m, id, 1);
  const rng = new Rng(hash(hash(m.seed, hashText(p.id)), p.nonce++));
  p.shop = [];
  for (let i = 0; i < SHOP_SLOTS; i++) p.shop.push(drawUnit(m, rng, p.level)?.id ?? null);
}

function income(p: PlayerState, round: number): number {
  if (round <= 1) return 2;
  const base = round <= 3 ? 3 : 5;
  const interest = Math.min(5, Math.floor(p.gold / 10));
  const s = Math.abs(p.streak);
  const streak = s >= 5 ? 3 : s >= 4 ? 2 : s >= 2 ? 1 : 0;
  return base + interest + streak;
}

function beginShop(m: MatchState, now: number): void {
  m.round++;
  m.phase = "shop";
  m.fights = [];
  m.endsAt = now + (m.round === 1 ? FIRST_SHOP_MS : SHOP_MS);
  for (const p of alive(m)) {
    p.ready = p.gone;
    p.gold += income(p, m.round);
    if (m.round >= 2) addXp(p, 2);
    if (p.locked) p.locked = false;
    else rollShop(m, p);
  }
}

function read(p: PlayerState, place: Place): Piece | null {
  return (place.zone === "board" ? p.board : p.bench)[place.i] ?? null;
}

function write(p: PlayerState, place: Place, piece: Piece | null): void {
  (place.zone === "board" ? p.board : p.bench)[place.i] = piece;
}

function validPlace(place: Place | undefined): place is Place {
  if (!place || (place.zone !== "board" && place.zone !== "bench") || !Number.isInteger(place.i) || place.i < 0) return false;
  return place.i < (place.zone === "board" ? BOARD_SLOTS : BENCH_SLOTS);
}

function allPlaces(): Place[] {
  const out: Place[] = [];
  for (let i = 0; i < BOARD_SLOTS; i++) out.push({ zone: "board", i });
  for (let i = 0; i < BENCH_SLOTS; i++) out.push({ zone: "bench", i });
  return out;
}

// Three of a kind and star become one of the next star, on the board if any of them was there; their
// items are kept (up to three, the rest back to the inventory).
function merge(p: PlayerState): void {
  for (;;) {
    const groups = new Map<string, Place[]>();
    for (const place of allPlaces()) {
      const q = read(p, place);
      if (!q || q.star >= 3) continue;
      const key = `${q.id}:${q.star}`;
      groups.set(key, [...(groups.get(key) ?? []), place]);
    }
    const trio = [...groups.values()].find((g) => g.length >= 3);
    if (!trio) return;
    const three = trio.slice(0, 3).sort((a, b) => (a.zone === b.zone ? 0 : a.zone === "board" ? -1 : 1));
    const first = read(p, three[0]) as Piece;
    const items: string[] = [];
    for (const place of three) {
      items.push(...((read(p, place) as Piece).items ?? []));
      write(p, place, null);
    }
    write(p, three[0], { id: first.id, star: first.star + 1, items: items.slice(0, MAX_ITEMS) });
    for (const extra of items.slice(MAX_ITEMS)) if (p.items.length < MAX_INVENTORY) p.items.push(extra);
  }
}

function countSameOneStar(p: PlayerState, id: string): number {
  let n = 0;
  for (const place of allPlaces()) {
    const q = read(p, place);
    if (q && q.id === id && q.star === 1) n++;
  }
  return n;
}

function firstFree(p: PlayerState): Place | null {
  const bench = p.bench.findIndex((q) => !q);
  if (bench >= 0) return { zone: "bench", i: bench };
  return null;
}

// Applies one shopping action to a player. Throws RuleError with a code if it is not allowed.
export function act(m: MatchState, id: string, action: Action): void {
  const p = player(m, id);
  if (!p || p.place !== 0) throw new RuleError("notInMatch");
  if (m.phase !== "shop") throw new RuleError("notShopPhase");
  switch (action?.t) {
    case "buy": {
      const unit = Number.isInteger(action.slot) ? p.shop[action.slot] : undefined;
      const def = unit ? unitDef(unit) : undefined;
      if (!unit || !def) throw new RuleError("emptySlot");
      if (p.gold < def.cost) throw new RuleError("noGold");
      const wanted = validPlace(action.to) && !read(p, action.to) && (action.to.zone === "bench" || boardCount(p.board) < boardCap(p)) ? action.to : null;
      const spot = wanted ?? firstFree(p);
      if (!spot && countSameOneStar(p, unit) < 2) throw new RuleError("noRoom");
      p.gold -= def.cost;
      p.shop[action.slot] = null;
      const piece: Piece = { id: unit, star: 1, items: [] };
      if (spot) write(p, spot, piece);
      else {
        // Every seat is taken but this copy completes a trio: it joins the two it matches.
        const at = allPlaces().find((place) => read(p, place)?.id === unit && read(p, place)?.star === 1) as Place;
        const twin = read(p, at) as Piece;
        const others = allPlaces().filter((place) => read(p, place)?.id === unit && read(p, place)?.star === 1).slice(0, 2);
        const items = others.flatMap((place) => (read(p, place) as Piece).items ?? []);
        for (const place of others) write(p, place, null);
        write(p, at, { id: unit, star: 2, items: items.slice(0, MAX_ITEMS) });
        void twin;
      }
      merge(p);
      return;
    }
    case "reroll":
      if (p.gold < REROLL_COST) throw new RuleError("noGold");
      p.gold -= REROLL_COST;
      rollShop(m, p);
      return;
    case "xp":
      if (p.level >= MAX_LEVEL) throw new RuleError("maxLevel");
      if (p.gold < XP_COST) throw new RuleError("noGold");
      p.gold -= XP_COST;
      addXp(p, XP_PER_BUY);
      return;
    case "lock":
      p.locked = !p.locked;
      return;
    case "sell": {
      if (!validPlace(action.from)) throw new RuleError("badPlace");
      const q = read(p, action.from);
      const def = q ? unitDef(q.id) : undefined;
      if (!q || !def) throw new RuleError("noUnit");
      write(p, action.from, null);
      p.gold += sellValue(def.cost as Cost, q.star);
      returnToPool(m, q.id, copiesOf(q.star));
      for (const it of q.items ?? []) if (p.items.length < MAX_INVENTORY) p.items.push(it);
      return;
    }
    case "move": {
      if (!validPlace(action.from) || !validPlace(action.to)) throw new RuleError("badPlace");
      const moving = read(p, action.from);
      if (!moving) throw new RuleError("noUnit");
      const there = read(p, action.to);
      const entersBoard = action.from.zone === "bench" && action.to.zone === "board" && !there;
      if (entersBoard && boardCount(p.board) >= boardCap(p)) throw new RuleError("boardFull");
      write(p, action.from, there);
      write(p, action.to, moving);
      return;
    }
    case "equip": {
      if (!validPlace(action.to)) throw new RuleError("badPlace");
      const item = Number.isInteger(action.item) ? p.items[action.item] : undefined;
      if (!item) throw new RuleError("noItem");
      const q = read(p, action.to);
      if (!q) throw new RuleError("noUnit");
      const next = equip(q.items ?? [], item);
      if (!next) throw new RuleError("itemFull");
      write(p, action.to, { ...q, items: next });
      p.items.splice(action.item, 1);
      return;
    }
    case "pick":
      if (p.offer.length === 0) throw new RuleError("badAction");
      pick(m, p, action.i);
      return;
    case "ready":
      p.ready = true;
      return;
    default:
      throw new RuleError("badAction");
  }
}

// ---------------------------------------------------------------- bots

function strength(q: Piece): number {
  const def = unitDef(q.id);
  return def ? def.cost * [0, 1, 3, 9][q.star] + (q.items?.length ?? 0) : 0;
}

// Fills empty board seats from the bench, strongest first (also what a human's idle board gets).
function autoFill(p: PlayerState): void {
  while (boardCount(p.board) < boardCap(p)) {
    let best = -1;
    for (let i = 0; i < p.bench.length; i++) {
      const q = p.bench[i];
      if (q && (best < 0 || strength(q) > strength(p.bench[best] as Piece))) best = i;
    }
    if (best < 0) return;
    const def = unitDef((p.bench[best] as Piece).id) as UnitDef;
    const seat = seatFor(p, def);
    if (seat === null) return;
    p.board[seat] = p.bench[best];
    p.bench[best] = null;
  }
}

// Melee in the front columns, shooters at the back, middle rows first.
export function seatFor(p: PlayerState, def: UnitDef): number | null {
  const ranged = def.range > MELEE_REACH;
  const cols = ranged ? [3, 2, 1, 0] : [0, 1, 2, 3];
  for (const col of cols) {
    for (const row of [1, 0, 2]) {
      const slot = row * BOARD_COLS + col;
      if (!p.board[slot]) return slot;
    }
  }
  return null;
}

function botTurn(m: MatchState, p: PlayerState): void {
  const rng = new Rng(hash(hash(m.seed, hashText(p.id)), m.round * 977));
  const owned = new Map<string, number>();
  for (const q of [...p.board, ...p.bench]) if (q) owned.set(q.id, (owned.get(q.id) ?? 0) + 1);
  const origins = new Map<string, number>();
  for (const q of p.board) {
    const def = q ? unitDef(q.id) : undefined;
    if (def) origins.set(def.origin, (origins.get(def.origin) ?? 0) + 1);
  }
  const favourite = [...origins.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const reserve = Math.min(50, Math.floor(m.round / 4) * 10);
  const wantLevel = Math.min(MAX_LEVEL, 2 + Math.floor(m.round / 3));
  const tryAct = (action: Action) => {
    try {
      act(m, p.id, action);
      return true;
    } catch {
      return false;
    }
  };
  for (let guard = 0; guard < 30; guard++) {
    if (p.level < wantLevel && p.gold - XP_COST >= Math.min(reserve, 10) && tryAct({ t: "xp" })) continue;
    let bought = false;
    for (let slot = 0; slot < SHOP_SLOTS; slot++) {
      const id = p.shop[slot];
      const def = id ? unitDef(id) : undefined;
      if (!id || !def || p.gold - def.cost < reserve) continue;
      const wanted = owned.has(id) || def.origin === favourite || boardCount(p.board) + p.bench.filter(Boolean).length < p.level + 2 || rng.int(4) === 0;
      if (wanted && tryAct({ t: "buy", slot })) {
        owned.set(id, (owned.get(id) ?? 0) + 1);
        bought = true;
      }
    }
    if (bought) continue;
    if (p.gold - REROLL_COST >= reserve + 10 && p.level >= 6 && rng.int(3) > 0 && tryAct({ t: "reroll" })) continue;
    break;
  }
  // Sell the weakest bench units when the bench is nearly full.
  while (p.bench.filter(Boolean).length > BENCH_SLOTS - 2) {
    let worst = -1;
    p.bench.forEach((q, i) => {
      if (q && (worst < 0 || strength(q) < strength(p.bench[worst] as Piece))) worst = i;
    });
    if (worst < 0 || !tryAct({ t: "sell", from: { zone: "bench", i: worst } })) break;
  }
  // Swap the weakest board unit for a stronger bench one.
  for (let pass = 0; pass < 3; pass++) {
    let weakSeat = -1;
    p.board.forEach((q, i) => {
      if (q && (weakSeat < 0 || strength(q) < strength(p.board[weakSeat] as Piece))) weakSeat = i;
    });
    let strongBench = -1;
    p.bench.forEach((q, i) => {
      if (q && (strongBench < 0 || strength(q) > strength(p.bench[strongBench] as Piece))) strongBench = i;
    });
    if (weakSeat < 0 || strongBench < 0) break;
    if (strength(p.bench[strongBench] as Piece) <= strength(p.board[weakSeat] as Piece)) break;
    tryAct({ t: "move", from: { zone: "bench", i: strongBench }, to: { zone: "board", i: weakSeat } });
  }
  autoFill(p);
  // Items go onto the strongest unit that can take them.
  for (let guard = 0; guard < 10 && p.items.length > 0; guard++) {
    const seats = p.board.map((q, i) => ({ q, i })).filter((s) => s.q).sort((a, b) => strength(b.q as Piece) - strength(a.q as Piece));
    if (!seats.some((s) => tryAct({ t: "equip", item: 0, to: { zone: "board", i: s.i } }))) break;
  }
}

// ---------------------------------------------------------------- battle

function stageDamage(round: number): number {
  if (round <= 6) return 1;
  if (round <= 11) return 2;
  if (round <= 16) return 5;
  if (round <= 20) return 8;
  return 12;
}

// Monsters for a monster round: more and tougher as the match goes on.
export function monsterTeam(round: number): Team {
  const team: Team = new Array<Piece | null>(BOARD_SLOTS).fill(null);
  const plan: [string, number][] =
    round <= 1 ? [["jelly_spirit_leaf", 1], ["boar_club", 1]]
    : round <= 2 ? [["jelly_spirit_warrior", 1], ["ogre_club", 1], ["scarecrow_doll", 1]]
    : round <= 3 ? [["boar_club", 1], ["lizard_warrior_spear", 1], ["ogre_archer", 1], ["jelly_spirit_leaf", 1]]
    : round <= 9 ? [["boar_hammer", 2], ["lizard_warrior_horned", 2], ["ogre_bomber", 2], ["jelly_spirit_priestess", 2], ["ghost_knight_greatsword", 1]]
    : round <= 15 ? [["boar_chief", 2], ["ogre_chief", 2], ["scarecrow_yeti", 2], ["ogre_witch", 2], ["jelly_spirit_ice_plant", 2], ["fox_warrior_hookaxe", 2]]
    : [["valkyrie", 2], ["white_lion_knight", 2], ["ogre_chief", 3], ["scarecrow_dark_witch", 2], ["wing_knight", 2], ["boar_chief", 3], ["sea_god_ran", 2]];
  const front = [4, 0, 8, 5, 1, 9];
  const back = [7, 3, 11, 6, 2, 10];
  let f = 0;
  let b = 0;
  for (const [id, star] of plan) {
    const ranged = (unitDef(id)?.range ?? 0) > MELEE_REACH;
    const slot = ranged ? back[b++] : front[f++];
    team[slot] = { id, star, items: [] };
  }
  return team;
}

function dropsFor(round: number, won: boolean, rng: Rng): string[] {
  const count = round <= 3 ? 1 : won ? 2 : 1;
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(COMPONENTS[rng.int(COMPONENTS.length)] as Component);
  return out;
}

function copyTeam(team: Team): Team {
  return team.map((q) => (q ? { id: q.id, star: q.star, items: (q.items ?? []).slice() } : null));
}

// Pairs the living players: nobody faces the same foe twice running if it can be helped; an odd one out
// fights a copy of someone's board.
function pairings(m: MatchState, rng: Rng): [PlayerState, PlayerState, boolean][] {
  const list = alive(m).slice();
  for (let i = list.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  const out: [PlayerState, PlayerState, boolean][] = [];
  const left = list.slice();
  while (left.length >= 2) {
    const a = left.shift() as PlayerState;
    let k = left.findIndex((q) => q.id !== a.lastFoe);
    if (k < 0) k = 0;
    const [b] = left.splice(k, 1);
    out.push([a, b, false]);
  }
  if (left.length === 1) {
    const a = left[0];
    const others = list.filter((q) => q.id !== a.id);
    if (others.length > 0) out.push([a, others[rng.int(others.length)], true]);
  }
  return out;
}

function beginBattle(m: MatchState, now: number): void {
  for (const p of alive(m)) {
    if (p.offer.length > 0) pick(m, p, 0);
    if (p.bot || p.gone) botTurn(m, p);
    autoFill(p);
    p.ready = false;
  }
  const rng = new Rng(hash(m.seed, m.round * 7919));
  const fights: Fight[] = [];
  const pve = PVE_ROUNDS.includes(m.round);
  const monsters = pve ? monsterTeam(m.round) : null;
  if (monsters) {
    for (const p of alive(m)) {
      const seed = rng.int(4294967296);
      const r = simulate(p.board, monsters, seed);
      const won = r.winner === 0;
      fights.push({
        a: p.id, b: "pve", ghost: false, seed, left: copyTeam(p.board), right: copyTeam(monsters), winner: r.winner, ticks: r.ticks,
        damage: won ? 0 : Math.min(6, 1 + r.survivors), drops: dropsFor(m.round, won, new Rng(seed)),
      });
    }
  } else {
    for (const [a, b, ghost] of pairings(m, rng)) {
      const seed = rng.int(4294967296);
      const r = simulate(a.board, b.board, seed);
      fights.push({
        a: a.id, b: b.id, ghost, seed, left: copyTeam(a.board), right: copyTeam(b.board), winner: r.winner, ticks: r.ticks,
        damage: stageDamage(m.round) + r.survivors, drops: [],
      });
    }
  }
  m.fights = fights;
  m.phase = "battle";
  m.endsAt = now + battleLength(fights);
}

// How long a battle phase lasts: its longest fight, plus a pause to read the outcome.
export function battleLength(fights: Fight[]): number {
  const longest = fights.reduce((n, f) => Math.max(n, f.ticks), 0);
  return Math.min(MAX_BATTLE_MS, BATTLE_HOLD_MS + Math.ceil((longest / 20) * 1000) + BATTLE_PAD_MS);
}

function settleBattle(m: MatchState): void {
  for (const f of m.fights) {
    const a = player(m, f.a);
    if (!a) continue;
    if (f.b === "pve") {
      if (f.winner === 1) a.hp -= f.damage;
      for (const it of f.drops) if (a.items.length < MAX_INVENTORY) a.items.push(it);
      continue;
    }
    const b = player(m, f.b);
    if (!b) continue;
    const [winner, loser] = f.winner === 0 ? [a, b] : [b, a];
    const loserIsGhost = f.ghost && loser === b;
    const winnerIsGhost = f.ghost && winner === b;
    if (!loserIsGhost) {
      loser.hp -= f.damage;
      loser.streak = loser.streak < 0 ? loser.streak - 1 : -1;
    }
    if (!winnerIsGhost) {
      winner.gold += 1;
      winner.streak = winner.streak > 0 ? winner.streak + 1 : 1;
    }
    a.lastFoe = b.id;
    if (!f.ghost) b.lastFoe = a.id;
  }
  // The fallen leave the board; worst health first gets the worst place.
  const fallen = alive(m).filter((p) => p.hp <= 0).sort((x, y) => x.hp - y.hp);
  for (const p of fallen) eliminate(m, p);
}

// ---------------------------------------------------------------- clock

// Moves the match on as far as `now` allows. Answers whether anything changed.
export function advance(m: MatchState, now: number): boolean {
  switch (m.phase) {
    case "lobby":
      if (humans(m).length === 0) return false;
      if (now < m.endsAt && m.players.length < MAX_PLAYERS) return false;
      start(m, now);
      return true;
    case "shop": {
      const waiting = alive(m).filter((p) => !p.bot && !p.gone && !p.ready);
      if (now < m.endsAt && waiting.length > 0) return false;
      if (alive(m).every((p) => p.bot || p.gone) && now < m.endsAt) return false;
      beginBattle(m, now);
      return true;
    }
    case "battle":
      if (now < m.endsAt) return false;
      settleBattle(m);
      // Once no human is left in it, the bots need not play it out.
      if (alive(m).length <= 1 || (humans(m).length > 0 && humans(m).every((p) => p.place > 0 || p.gone))) {
        finish(m);
        return true;
      }
      beginShop(m, now);
      return true;
    case "over":
      return false;
  }
}

function finish(m: MatchState): void {
  const left = alive(m).sort((a, b) => b.hp - a.hp);
  let place = left.length;
  for (let i = left.length - 1; i >= 0; i--) left[i].place = place--;
  m.phase = "over";
}

// Rank points for a final place.
export function rankDelta(place: number): number {
  return [0, 40, 15, -10, -30][Math.max(1, Math.min(4, place))];
}
