import { BOARD_COLS, TACTICS, simulate, type Piece, type Tactic, type Team } from "./battle";
import { COMPONENTS, MAX_ITEMS, combine } from "./items";
import { Rng, hash, hashText } from "./rng";
import { MELEE_REACH, UNITS, unitDef, type Cost, type UnitDef } from "./units";

// A 2v2 coaches' match: four coaches in two teams, each coach drafts two champions, and the two teams'
// four champions fight it out over a best of three sets. Pure functions over plain data: the server
// keeps a MatchState in the room and runs these on every tick and player call; the offline practice
// runs the very same functions in the browser. Time is always passed in, randomness always seeded.

export const MAX_PLAYERS = 4;
export const CHAMPS_PER_COACH = 2;
export const SETS_TO_WIN = 2;
export const LOBBY_MS = 20_000;
export const BAN_MS = 15_000;
export const PICK_MS = 12_000;
// Set prep ends early once every coach is ready, so the clock can be generous.
export const PLAN_MS = 30_000;
// A bot takes this long over its ban or pick, so people can see it happen.
const BOT_THINK_MS = 1_400;
// A battle phase lasts as long as its fight plays, plus a pause to read the outcome.
export const BATTLE_PAD_MS = 3_500;
// The two teams stand facing each other this long before a fight starts moving.
export const BATTLE_HOLD_MS = 1_600;
export const MAX_BATTLE_MS = 34_000;
export const ITEM_OFFER = 3;
// A coach who drops out (a refresh, a lost connection) has this long to come back before it counts
// as surrendering. Meanwhile a bot coaches the seat.
export const REJOIN_MS = 20_000;

// Champions are units of every cost, raised so a cheap one can stand next to a dear one: power grows
// with both health and attack, so each is multiplied by about the square root of the cost gap.
export const CHAMP_BOOST: Record<Cost, number> = { 1: 3.3, 2: 2.7, 3: 1.85, 4: 1.3, 5: 0.9 };

// The champions: twenty units with clear roles (their class), at least two of each origin.
export const CHAMPIONS: string[] = [
  "white_lion_knight", "ogre_chief", "lizard_warrior_horned", "scarecrow_ice_warrior",
  "valkyrie", "boar_demon_mace", "ghost_knight_greatsword", "fox_warrior_hookaxe",
  "lizard_warrior_scimitar", "fox_warrior_chief", "jelly_spirit_wolf_warrior", "ghost_knight_rider",
  "wing_knight", "ogre_bomber", "jelly_spirit_ice_plant",
  "sea_god_ran", "scarecrow_dark_witch", "boar_undead_mage",
  "verdandi", "jelly_spirit_priestess",
];

// Per-champion fine tuning on top of the cost boost, from simulated 4v4 fights (each wins 45-54%).
export const CHAMP_TUNE: Record<string, number> = {
  white_lion_knight: 0.92, ogre_chief: 0.96, lizard_warrior_horned: 0.98, scarecrow_ice_warrior: 1.07,
  valkyrie: 0.98, boar_demon_mace: 0.97, ghost_knight_greatsword: 1.01, fox_warrior_hookaxe: 1.16,
  lizard_warrior_scimitar: 0.99, fox_warrior_chief: 1.09, jelly_spirit_wolf_warrior: 1, ghost_knight_rider: 1.06,
  wing_knight: 1.11, ogre_bomber: 0.87, jelly_spirit_ice_plant: 0.91,
  sea_god_ran: 0.95, scarecrow_dark_witch: 0.97, boar_undead_mage: 0.93,
  verdandi: 1.3, jelly_spirit_priestess: 1.1,
};

// The few that won most in the simulations: offered as ban suggestions.
export const BAN_SUGGEST: string[] = ["valkyrie", "fox_warrior_chief", "fox_warrior_hookaxe", "sea_god_ran"];

export function isChampion(id: string): boolean {
  return CHAMPIONS.includes(id);
}

// Champions hit harder than their unit does, so a set's fight is over in about a dozen seconds.
export const CHAMP_FURY = 1.7;

// Pick order through the seats: A1, B1, B2, A2, A1, B1, B2, A2 (seats 0 and 1 are team A, 2 and 3 team B).
export const PICK_ORDER = [0, 2, 3, 1, 0, 2, 3, 1];

export type Phase = "lobby" | "ban" | "pick" | "plan" | "battle" | "over";

export interface PlayerState {
  id: string;
  name: string;
  bot: boolean;
  // A human who left: a bot coaches their seat from then on.
  gone: boolean;
  // Gave up: loses whatever the team does.
  surrendered: boolean;
  // When a human dropped out (0 while connected).
  leftAt: number;
  ready: boolean;
  team: 0 | 1;
  ban: string | null;
  champs: string[];
  // Items per champion, same order as champs.
  gear: string[][];
  // This set's item choices (empty once one is taken).
  offer: string[];
  // This set's order for the coach's champions.
  tactic: Tactic;
  // 0 while playing, then 1 for a win and 2 for a loss.
  place: number;
}

export interface Fight {
  seed: number;
  // Team A on the left (side 0), team B on the right.
  left: Team;
  right: Team;
  winner: 0 | 1;
  ticks: number;
}

export interface MatchState {
  id: string;
  seed: number;
  phase: Phase;
  // The set being prepared or fought (1-based); 0 before the first.
  round: number;
  endsAt: number;
  // When the current phase (or pick turn) began.
  phaseStart: number;
  players: PlayerState[];
  bans: string[];
  // Index into PICK_ORDER of the coach picking now.
  pickTurn: number;
  score: [number, number];
  fights: Fight[];
  // 0 or 1 once over.
  winner: 0 | 1 | null;
  // Places already turned into rank points, so a retry cannot pay twice.
  settled: boolean;
  // Raised by the server on every save, so a client can tell an older copy from a newer one.
  rev?: number;
  // The server keeps a copy of this match outside its room (see keepCopy in server.ts).
  saved?: boolean;
}

export type Action =
  | { t: "ban"; id: string }
  | { t: "pick"; id: string }
  | { t: "item"; i: number; champ: number }
  | { t: "tactic"; id: Tactic }
  | { t: "ready" };

export class RuleError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "RuleError";
  }
}

export const BOT_NAMES = ["Rune Raven", "Frost Wolf", "Ember Fox", "Iron Boar", "Mist Wisp", "Jade Golem", "Storm Ogre", "Ash Lizard"];

const FINISHED_ITEMS: string[] = COMPONENTS.flatMap((a, i) => COMPONENTS.slice(i).map((b) => combine(a, b)));

// ---------------------------------------------------------------- setup

export function newMatch(id: string, seed: number, now: number): MatchState {
  return {
    id, seed: seed >>> 0, phase: "lobby", round: 0, endsAt: now + LOBBY_MS, phaseStart: now,
    players: [], bans: [], pickTurn: 0, score: [0, 0], fights: [], winner: null, settled: false,
  };
}

function blankPlayer(id: string, name: string, bot: boolean, team: 0 | 1): PlayerState {
  return { id, name, bot, gone: false, surrendered: false, leftAt: 0, ready: false, team, ban: null, champs: [], gear: [], offer: [], tactic: "none", place: 0 };
}

export function humans(m: MatchState): PlayerState[] {
  return m.players.filter((p) => !p.bot);
}

// Players still in the match (not yet given a result).
export function alive(m: MatchState): PlayerState[] {
  return m.players.filter((p) => p.place === 0);
}

export function player(m: MatchState, id: string): PlayerState | undefined {
  return m.players.find((p) => p.id === id);
}

export function teamOf(m: MatchState, team: 0 | 1): PlayerState[] {
  return m.players.filter((p) => p.team === team);
}

// Every champion already taken or banned.
export function taken(m: MatchState): Set<string> {
  const out = new Set<string>(m.bans);
  for (const p of m.players) for (const c of p.champs) out.add(c);
  return out;
}

// The coach whose pick it is, during the pick phase.
export function picker(m: MatchState): PlayerState | undefined {
  if (m.phase !== "pick") return undefined;
  return m.players[PICK_ORDER[m.pickTurn]];
}

// How many champions the coach at this pick turn should already have before picking.
function picksBefore(turn: number): number {
  const seat = PICK_ORDER[turn];
  return PICK_ORDER.slice(0, turn).filter((s) => s === seat).length;
}

// Joins the lobby. Answers false when the lobby is full or the match already began.
export function join(m: MatchState, id: string, name: string): boolean {
  if (player(m, id)) return true;
  if (m.phase !== "lobby" || m.players.length >= MAX_PLAYERS) return false;
  m.players.push(blankPlayer(id, name, false, m.players.length < 2 ? 0 : 1));
  return true;
}

// A human leaving: out of the lobby entirely, or handed to a bot mid-match until they come back.
export function leave(m: MatchState, id: string, now = 0): void {
  const p = player(m, id);
  if (!p) return;
  if (m.phase === "lobby") {
    m.players = m.players.filter((q) => q.id !== id);
    m.players.forEach((q, i) => {
      q.team = i < 2 ? 0 : 1;
    });
    return;
  }
  p.gone = true;
  p.ready = true;
  p.leftAt = now;
}

// A human back in their seat (after a refresh): they coach again unless they already gave up.
export function rejoin(m: MatchState, id: string): boolean {
  const p = player(m, id);
  if (!p || p.surrendered || m.phase === "over") return false;
  p.gone = false;
  p.leftAt = 0;
  if (m.phase === "plan") p.ready = false;
  return true;
}

// Seconds left for a dropped-out human to come back.
export function rejoinLeft(p: PlayerState, now: number): number {
  if (!p.gone || p.surrendered || !p.leftAt) return 0;
  return Math.max(0, Math.ceil((p.leftAt + REJOIN_MS - now) / 1000));
}

// Giving up: a bot coaches the seat for the teammate, and the one who gave up loses either way.
export function forfeit(m: MatchState, id: string): void {
  const p = player(m, id);
  if (!p) return;
  if (m.phase === "lobby") {
    leave(m, id);
    return;
  }
  p.gone = true;
  p.ready = true;
  if (m.phase === "over") return;
  p.surrendered = true;
  p.place = 2;
}

// ---------------------------------------------------------------- champions

// A champion on the field: one star, raised by its cost's boost, carrying its coach's items for it.
export function champPiece(id: string, items: string[], tactic: Tactic = "none"): Piece {
  const def = unitDef(id);
  const boost = def ? Math.round(CHAMP_BOOST[def.cost] * (CHAMP_TUNE[id] ?? 1) * 1000) / 1000 : 1;
  return { id, star: 1, items: items.slice(0, MAX_ITEMS), boost, fury: CHAMP_FURY, tactic };
}

// Places a team's champions: melee in the front columns, ranged behind, spread over the rows.
export function lineUp(team: { id: string; items: string[]; tactic?: Tactic }[]): Team {
  const board: Team = new Array<Piece | null>(BOARD_COLS * 3).fill(null);
  const melee = team.filter((c) => (unitDef(c.id)?.range ?? 0) <= MELEE_REACH);
  const ranged = team.filter((c) => (unitDef(c.id)?.range ?? 0) > MELEE_REACH);
  const rows = [1, 0, 2];
  const put = (list: { id: string; items: string[]; tactic?: Tactic }[], cols: number[]) => {
    list.forEach((c, i) => {
      const col = cols[Math.floor(i / 3)] ?? cols[cols.length - 1];
      let slot = rows[i % 3] * BOARD_COLS + col;
      while (board[slot]) slot = (slot + BOARD_COLS) % board.length;
      board[slot] = champPiece(c.id, c.items, c.tactic ?? "none");
    });
  };
  put(melee, [0, 1]);
  put(ranged, [2, 3]);
  return board;
}

export function teamBoard(m: MatchState, team: 0 | 1): Team {
  const list: { id: string; items: string[]; tactic: Tactic }[] = [];
  for (const p of teamOf(m, team)) p.champs.forEach((id, i) => list.push({ id, items: p.gear[i] ?? [], tactic: p.tactic }));
  return lineUp(list);
}

// ---------------------------------------------------------------- bots

function botRng(m: MatchState, p: PlayerState, salt: number): Rng {
  return new Rng(hash(hash(m.seed, hashText(p.id)), salt));
}

// How much a bot wants a champion: dearer is stronger, sharing a trait with the team helps, and a team
// with no front line wants melee.
function botScore(m: MatchState, p: PlayerState, def: UnitDef, rng: Rng): number {
  const mates = teamOf(m, p.team)
    .flatMap((q) => q.champs)
    .map((id) => unitDef(id))
    .filter((d): d is UnitDef => Boolean(d));
  let score = rng.int(12);
  for (const d of mates) {
    if (d.origin === def.origin) score += 9;
    if (d.cls === def.cls) score += 7;
  }
  const melee = mates.filter((d) => d.range <= MELEE_REACH).length;
  if (melee === 0 && def.range <= MELEE_REACH) score += 10;
  if (melee >= 2 && def.range <= MELEE_REACH) score -= 8;
  return score;
}

function bestOpen(m: MatchState, p: PlayerState, salt: number): string {
  const gone = taken(m);
  const rng = botRng(m, p, salt);
  let best = "";
  let bestScore = -1e9;
  for (const def of UNITS) {
    if (gone.has(def.id) || !isChampion(def.id)) continue;
    const s = botScore(m, p, def, rng);
    if (s > bestScore) {
      bestScore = s;
      best = def.id;
    }
  }
  return best;
}

function botBan(m: MatchState, p: PlayerState): void {
  if (p.ban) return;
  const gone = taken(m);
  const rng = botRng(m, p, 11);
  const dear = BAN_SUGGEST.filter((id) => !gone.has(id)).map((id) => unitDef(id)).filter((d): d is UnitDef => Boolean(d));
  if (dear.length === 0) return;
  const id = dear[rng.int(dear.length)].id;
  p.ban = id;
  m.bans.push(id);
}

function addChamp(p: PlayerState, id: string): void {
  p.champs.push(id);
  p.gear.push([]);
}

function autoPick(m: MatchState, p: PlayerState): void {
  const id = bestOpen(m, p, 100 + m.pickTurn);
  if (id) addChamp(p, id);
}

// The champion with fewer items.
function leastGeared(p: PlayerState): number {
  return (p.gear[0]?.length ?? 99) <= (p.gear[1]?.length ?? 99) ? 0 : 1;
}

// Gives an offered item to one of the coach's champions (another one if that one is full).
function takeItem(p: PlayerState, i: number, champ: number): void {
  const item = p.offer[i];
  p.offer = [];
  if (!item || !p.champs[champ]) return;
  let to = champ;
  if ((p.gear[to] ?? []).length >= MAX_ITEMS) to = p.gear.findIndex((g) => g.length < MAX_ITEMS);
  if (to < 0) return;
  p.gear[to] = [...(p.gear[to] ?? []), item];
}

// ---------------------------------------------------------------- actions

export function act(m: MatchState, id: string, action: Action): void {
  const p = player(m, id);
  if (!p) throw new RuleError("notInMatch");
  if (p.place !== 0 || p.gone) throw new RuleError("eliminated");
  if (!action || typeof action !== "object") throw new RuleError("badAction");
  switch (action.t) {
    case "ban": {
      if (m.phase !== "ban") throw new RuleError("notNow");
      if (p.ban) throw new RuleError("alreadyBanned");
      if (typeof action.id !== "string" || !isChampion(action.id)) throw new RuleError("badAction");
      if (taken(m).has(action.id)) throw new RuleError("taken");
      p.ban = action.id;
      m.bans.push(action.id);
      return;
    }
    case "pick": {
      if (m.phase !== "pick") throw new RuleError("notNow");
      if (picker(m)?.id !== p.id || p.champs.length !== picksBefore(m.pickTurn)) throw new RuleError("notYourTurn");
      if (typeof action.id !== "string" || !isChampion(action.id)) throw new RuleError("badAction");
      if (taken(m).has(action.id)) throw new RuleError("taken");
      addChamp(p, action.id);
      return;
    }
    case "item": {
      if (m.phase !== "plan") throw new RuleError("notNow");
      if (!Number.isInteger(action.i) || !Number.isInteger(action.champ) || action.i < 0 || action.i >= p.offer.length) throw new RuleError("badAction");
      if (action.champ < 0 || action.champ >= p.champs.length) throw new RuleError("badAction");
      if ((p.gear[action.champ] ?? []).length >= MAX_ITEMS) throw new RuleError("itemsFull");
      takeItem(p, action.i, action.champ);
      return;
    }
    case "tactic": {
      if (m.phase !== "plan") throw new RuleError("notNow");
      if (!TACTICS.includes(action.id)) throw new RuleError("badAction");
      p.tactic = action.id;
      return;
    }
    case "ready": {
      if (m.phase !== "plan") throw new RuleError("notNow");
      p.ready = true;
      return;
    }
    default:
      throw new RuleError("badAction");
  }
}

// ---------------------------------------------------------------- phases

function seatBots(m: MatchState): void {
  const used = new Set(m.players.map((p) => p.name));
  const rng = new Rng(hash(m.seed, 7));
  const names = BOT_NAMES.filter((n) => !used.has(n));
  while (m.players.length < MAX_PLAYERS) {
    const name = names.splice(rng.int(names.length), 1)[0] ?? `Bot ${m.players.length + 1}`;
    m.players.push(blankPlayer(`bot-${m.players.length}`, name, true, m.players.length < 2 ? 0 : 1));
  }
}

function setPhase(m: MatchState, phase: Phase, now: number, ms: number): void {
  m.phase = phase;
  m.phaseStart = now;
  m.endsAt = now + ms;
  for (const p of m.players) p.ready = p.bot || p.gone;
}

function start(m: MatchState, now: number): void {
  seatBots(m);
  m.round = 0;
  setPhase(m, "ban", now, BAN_MS);
}

function beginPicks(m: MatchState, now: number): void {
  for (const p of m.players) if (!p.ban && (p.bot || p.gone)) botBan(m, p);
  m.pickTurn = 0;
  setPhase(m, "pick", now, PICK_MS);
}

function nextPick(m: MatchState, now: number): void {
  m.pickTurn++;
  if (m.pickTurn >= PICK_ORDER.length) {
    beginPlan(m, now);
    return;
  }
  m.phaseStart = now;
  m.endsAt = now + PICK_MS;
}

function beginPlan(m: MatchState, now: number): void {
  m.round++;
  setPhase(m, "plan", now, PLAN_MS);
  for (const p of m.players) {
    const rng = new Rng(hash(hash(m.seed, hashText(p.id)), 500 + m.round));
    const pool = FINISHED_ITEMS.slice();
    const offer: string[] = [];
    for (let i = 0; i < ITEM_OFFER && pool.length; i++) offer.push(pool.splice(rng.int(pool.length), 1)[0]);
    p.offer = p.gear.some((g) => g.length < MAX_ITEMS) ? offer : [];
  }
}

function beginBattle(m: MatchState, now: number): void {
  for (const p of m.players) {
    // Bots (and absent coaches) pick an order for the set.
    if (p.bot || p.gone) p.tactic = TACTICS[botRng(m, p, 700 + m.round).int(TACTICS.length)];
    if (p.offer.length === 0) continue;
    // Bots take a random offer; anyone who let the clock run out gets their first one.
    const i = p.bot || p.gone ? botRng(m, p, 900 + m.round).int(p.offer.length) : 0;
    takeItem(p, i, leastGeared(p));
  }
  const left = teamBoard(m, 0);
  const right = teamBoard(m, 1);
  const seed = hash(m.seed, 1000 + m.round);
  const r = simulate(left, right, seed);
  m.fights.push({ seed, left, right, winner: r.winner, ticks: r.ticks });
  setPhase(m, "battle", now, battleLength(r.ticks));
}

export function battleLength(ticks: number): number {
  return Math.min(MAX_BATTLE_MS, BATTLE_HOLD_MS + Math.ceil((ticks / 20) * 1000) + BATTLE_PAD_MS);
}

function settleSet(m: MatchState, now: number): void {
  const f = m.fights[m.fights.length - 1];
  if (f) m.score[f.winner]++;
  if (m.score[0] >= SETS_TO_WIN || m.score[1] >= SETS_TO_WIN) {
    finish(m, m.score[0] > m.score[1] ? 0 : 1);
    return;
  }
  beginPlan(m, now);
}

function finish(m: MatchState, winner: 0 | 1): void {
  m.winner = winner;
  for (const p of m.players) if (p.place === 0) p.place = p.team === winner ? 1 : 2;
  m.phase = "over";
}

// Moves the match on as far as `now` allows. Answers whether anything changed.
export function advance(m: MatchState, now: number): boolean {
  if (m.phase === "over") return false;
  if (m.phase === "lobby") {
    if (humans(m).length === 0) return false;
    if (now < m.endsAt && m.players.length < MAX_PLAYERS) return false;
    start(m, now);
    return true;
  }
  // Away too long: that counts as surrendering.
  let timedOut = false;
  for (const p of humans(m)) {
    if (p.gone && !p.surrendered && p.leftAt > 0 && now - p.leftAt >= REJOIN_MS) {
      p.surrendered = true;
      p.place = 2;
      timedOut = true;
    }
  }
  // No human left to coach: the score stands as it is.
  if (humans(m).every((p) => p.surrendered)) {
    finish(m, m.score[1] > m.score[0] ? 1 : 0);
    return true;
  }
  if (timedOut) {
    advance(m, now);
    return true;
  }
  switch (m.phase) {
    case "ban": {
      let changed = false;
      if (now >= m.phaseStart + BOT_THINK_MS) {
        for (const p of m.players) {
          if ((p.bot || p.gone) && !p.ban) {
            botBan(m, p);
            changed = true;
          }
        }
      }
      const waiting = m.players.some((p) => !p.ban);
      if (now < m.endsAt && waiting) return changed;
      beginPicks(m, now);
      return true;
    }
    case "pick": {
      const p = picker(m);
      if (!p) {
        beginPlan(m, now);
        return true;
      }
      if (p.champs.length > picksBefore(m.pickTurn)) {
        nextPick(m, now);
        return true;
      }
      if (((p.bot || p.gone) && now >= m.phaseStart + BOT_THINK_MS) || now >= m.endsAt) {
        autoPick(m, p);
        nextPick(m, now);
        return true;
      }
      return false;
    }
    case "plan": {
      const waiting = m.players.some((p) => !p.ready && !p.bot && !p.gone);
      if (now < m.endsAt && waiting) return false;
      beginBattle(m, now);
      return true;
    }
    case "battle":
      if (now < m.endsAt) return false;
      settleSet(m, now);
      return true;
  }
  return false;
}

// ---------------------------------------------------------------- suggestions

export type SuggestReason = "synergy" | "front" | "damage" | "support" | "strong";

const FRONT = new Set(["guardian", "warrior"]);
const DAMAGE = new Set(["ranger", "mage", "assassin"]);

// Champions worth a look for this coach right now, each with why: during the ban, the strongest in
// simulations; during picks, what the team lacks (a front line, damage, healing) and what shares an
// origin or class with the team's champions.
export function suggest(m: MatchState, p: PlayerState): { id: string; reason: SuggestReason }[] {
  const gone = taken(m);
  const open = CHAMPIONS.filter((id) => !gone.has(id));
  if (m.phase === "ban") return BAN_SUGGEST.filter((id) => open.includes(id)).slice(0, 3).map((id) => ({ id, reason: "strong" as const }));
  const team = teamOf(m, p.team).flatMap((q) => q.champs).map((id) => unitDef(id)).filter((d): d is UnitDef => Boolean(d));
  const hasFront = team.some((d) => FRONT.has(d.cls));
  const hasDamage = team.some((d) => DAMAGE.has(d.cls));
  const hasSupport = team.some((d) => d.cls === "mystic");
  const scored = open.map((id) => {
    const d = unitDef(id) as UnitDef;
    const shared = team.filter((t) => t.origin === d.origin || t.cls === d.cls).length;
    let reason: SuggestReason = "strong";
    let score = BAN_SUGGEST.includes(id) ? 2 : 0;
    if (shared > 0) {
      score += 6 + shared * 2;
      reason = "synergy";
    }
    if (!hasFront && FRONT.has(d.cls)) {
      score += 8;
      reason = "front";
    } else if (hasFront && !hasDamage && DAMAGE.has(d.cls)) {
      score += 8;
      reason = "damage";
    } else if (team.length >= 2 && !hasSupport && d.cls === "mystic") {
      score += 5;
      reason = "support";
    }
    return { id, reason, score };
  });
  scored.sort((a, b) => b.score - a.score || CHAMPIONS.indexOf(a.id) - CHAMPIONS.indexOf(b.id));
  return scored.slice(0, 3).map(({ id, reason }) => ({ id, reason }));
}

// Rank points for a result: 1 = the team won, 2 = it lost (or the coach surrendered).
export function rankDelta(place: number): number {
  return place === 1 ? 30 : -20;
}
