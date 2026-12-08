import { BOARD_COLS, TACTICS, simulate, type Piece, type Tactic, type Team } from "./battle";
import { LEVEL_MAX, levelLift, STAR_MAX, starLift, starSkill } from "./economy";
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

// Every account starts with these eight: all six classes, four origin pairs (each a synergy), none of
// the strongest. The other twelve are bought with gold (see service.ts).
export const STARTER_CHAMPIONS: string[] = [
  "lizard_warrior_horned", "lizard_warrior_scimitar", "boar_demon_mace", "boar_undead_mage",
  "jelly_spirit_priestess", "jelly_spirit_ice_plant", "ogre_bomber", "ogre_chief",
];

// Expedition: one set per stage; the enemy coaches' champions grow stronger with each stage, and from
// the fourth stage on they also carry items.
export const EXPEDITION_LIVES = 3;

// Champion levels and stars, bought with gold and shards (service.ts; their worth in economy.ts): they
// raise the champion's health and attack (stars its skills too), in every mode. Borrowed champions
// fight at level 1 with no stars.
export const CHAMP_LEVEL_MAX = LEVEL_MAX;

// The level a coach's champion fights at.
export function champLevel(p: PlayerState, id: string): number {
  const level = p.levels?.[id] ?? 1;
  return p.own && !p.own.includes(id) ? 1 : Math.max(1, Math.min(CHAMP_LEVEL_MAX, Math.floor(level)));
}

// The stars a coach's champion fights with.
export function champStars(p: PlayerState, id: string): number {
  const stars = p.stars?.[id] ?? 0;
  return p.own && !p.own.includes(id) ? 0 : Math.max(0, Math.min(STAR_MAX, Math.floor(stars)));
}
// The enemy's strength in an expedition: well below an even match at stage 1, a little more each
// stage (an even match around stage 8).
const EXPEDITION_POWER_START = 0.6;
const EXPEDITION_POWER_STEP = 0.04;
const EXPEDITION_ITEMS_FROM = 6;
const EXPEDITION_ITEMS_EVERY = 6;
// The enemy's strength in the tutorial match (see `easy`).
const TUTORIAL_POWER = 0.45;
// Bots own the starters and a few more, so the draft board stays short: in a ranked or practice match
// a fixed few, in an expedition more with every stage (the enemy's roster grows as the run goes on).
const BOT_EXTRA = 4;
const BOT_EXTRA_PER_STAGE = 2;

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
  // The champions this (human) coach owns. Absent: may pick any (bots, offline practice).
  own?: string[];
  // Levels of the coach's champions above 1 (absent: all at level 1).
  levels?: Record<string, number>;
  // Stars of the coach's champions (absent: none).
  stars?: Record<string, number>;
  // What the coach did in each set fought so far: the order given and the item taken.
  log?: SetLog[];
  // A seat played from another player's recorded match instead of by a plain bot.
  rec?: Ghost;
  // The item taken in the set being prepared ("" for none), until the set's log entry is written.
  taken?: string;
}

export interface SetLog {
  tactic: Tactic;
  item: string;
}

// A coach's play recorded from a finished match, to be played again in someone else's match: the ban,
// the two champions and, per set, the order and the item taken. `key` tells whose record it is
// (a hash of the account), so nobody meets their own record; the account itself is never in a match.
export interface Ghost {
  id: string;
  key: number;
  name: string;
  rating: number;
  ban: string;
  champs: string[];
  sets: SetLog[];
  // Levels of the champions the player took (above 1), and their stars.
  levels?: Record<string, number>;
  stars?: Record<string, number>;
}

export type Mode = "ranked" | "expedition";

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
  // Ranked when absent.
  mode?: Mode;
  // The expedition stage this match is (1-based).
  stage?: number;
  // The tutorial match: the enemy team is weak enough that a first match is always won.
  easy?: boolean;
  // Recorded coaches waiting to fill empty seats when the match starts, before plain bots do.
  ghosts?: Ghost[];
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

export function newMatch(id: string, seed: number, now: number, mode: Mode = "ranked", stage = 1): MatchState {
  const m: MatchState = {
    id, seed: seed >>> 0, phase: "lobby", round: 0, endsAt: now + LOBBY_MS, phaseStart: now,
    players: [], bans: [], pickTurn: 0, score: [0, 0], fights: [], winner: null, settled: false,
  };
  if (mode === "expedition") {
    // One coach and bots: nobody else is coming, so it starts at once.
    m.mode = "expedition";
    m.stage = Math.max(1, Math.floor(stage));
    m.endsAt = now;
  }
  return m;
}

// Sets a team must win to take the match: two of three, or the single set of an expedition stage.
export function setsToWin(m: MatchState): number {
  return m.mode === "expedition" ? 1 : SETS_TO_WIN;
}

// How much stronger (or weaker) a team's champions are than usual: the enemy in an expedition stage,
// or in the tutorial match.
export function teamPower(m: MatchState, team: 0 | 1): number {
  if (m.easy && team === 1) return TUTORIAL_POWER;
  if (m.mode !== "expedition" || team !== 1) return 1;
  return EXPEDITION_POWER_START + EXPEDITION_POWER_STEP * ((m.stage ?? 1) - 1);
}

// Whether this coach may pick this champion now: one they own, or any while none they own is open
// (borrowed for this match).
export function mayPick(m: MatchState, p: PlayerState, id: string): boolean {
  if (!p.own || p.own.includes(id)) return true;
  const gone = taken(m);
  return !p.own.some((c) => isChampion(c) && !gone.has(c));
}

// Whether this coach may ban this champion: one an enemy coach could pick. Bots and recorded coaches
// own every champion; if none of what the enemy owns is still open, anything open may be banned.
export function mayBan(m: MatchState, p: PlayerState, id: string): boolean {
  const enemy = teamOf(m, p.team === 0 ? 1 : 0);
  if (enemy.some((q) => !q.own) || enemy.some((q) => q.own?.includes(id))) return true;
  const gone = taken(m);
  return !enemy.some((q) => q.own?.some((c) => isChampion(c) && !gone.has(c)));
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

// Joins the lobby. Answers false when the lobby is full or the match already began. `own`: the
// champions this coach owns (absent: all of them).
export function join(m: MatchState, id: string, name: string, own?: string[], levels?: Record<string, number>, stars?: Record<string, number>): boolean {
  if (player(m, id)) return true;
  if (m.phase !== "lobby" || m.players.length >= MAX_PLAYERS) return false;
  if (m.mode === "expedition" && m.players.length > 0) return false;
  const p = blankPlayer(id, name, false, m.players.length < 2 ? 0 : 1);
  if (own) p.own = own.filter(isChampion);
  const lv = cleanLevels(levels);
  if (lv) p.levels = lv;
  const st = cleanStars(stars);
  if (st) p.stars = st;
  m.players.push(p);
  return true;
}

// Levels worth keeping: champions only, whole numbers from 2 up to the most.
export function cleanLevels(levels: unknown): Record<string, number> | undefined {
  if (!levels || typeof levels !== "object") return undefined;
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(levels as Record<string, unknown>)) {
    if (isChampion(id) && typeof n === "number" && n >= 2) out[id] = Math.min(CHAMP_LEVEL_MAX, Math.floor(n));
  }
  return Object.keys(out).length ? out : undefined;
}

// Stars worth keeping: champions only, whole numbers from 1 up to the most.
export function cleanStars(stars: unknown): Record<string, number> | undefined {
  if (!stars || typeof stars !== "object") return undefined;
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(stars as Record<string, unknown>)) {
    if (isChampion(id) && typeof n === "number" && n >= 1) out[id] = Math.min(STAR_MAX, Math.floor(n));
  }
  return Object.keys(out).length ? out : undefined;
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
// `power` raises it further (the enemy in a later expedition stage); its level and stars too.
export function champPiece(id: string, items: string[], tactic: Tactic = "none", power = 1, level = 1, stars = 0): Piece {
  const def = unitDef(id);
  const lift = levelLift(level) * starLift(stars);
  const boost = def ? Math.round(CHAMP_BOOST[def.cost] * (CHAMP_TUNE[id] ?? 1) * power * lift * 1000) / 1000 : 1;
  const piece: Piece = { id, star: 1, items: items.slice(0, MAX_ITEMS), boost, fury: CHAMP_FURY, tactic };
  if (stars > 0) piece.skill = starSkill(stars);
  return piece;
}

// Places a team's champions: melee in the front columns, ranged behind, spread over the rows.
export function lineUp(team: { id: string; items: string[]; tactic?: Tactic; level?: number; stars?: number }[], power = 1): Team {
  const board: Team = new Array<Piece | null>(BOARD_COLS * 3).fill(null);
  const melee = team.filter((c) => (unitDef(c.id)?.range ?? 0) <= MELEE_REACH);
  const ranged = team.filter((c) => (unitDef(c.id)?.range ?? 0) > MELEE_REACH);
  const rows = [1, 0, 2];
  const put = (list: { id: string; items: string[]; tactic?: Tactic; level?: number; stars?: number }[], cols: number[]) => {
    list.forEach((c, i) => {
      const col = cols[Math.floor(i / 3)] ?? cols[cols.length - 1];
      let slot = rows[i % 3] * BOARD_COLS + col;
      while (board[slot]) slot = (slot + BOARD_COLS) % board.length;
      board[slot] = champPiece(c.id, c.items, c.tactic ?? "none", power, c.level ?? 1, c.stars ?? 0);
    });
  };
  put(melee, [0, 1]);
  put(ranged, [2, 3]);
  return board;
}

export function teamBoard(m: MatchState, team: 0 | 1): Team {
  const list: { id: string; items: string[]; tactic: Tactic; level: number; stars: number }[] = [];
  for (const p of teamOf(m, team)) p.champs.forEach((id, i) => list.push({ id, items: p.gear[i] ?? [], tactic: p.tactic, level: champLevel(p, id), stars: champStars(p, id) }));
  return lineUp(list, teamPower(m, team));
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
    if (gone.has(def.id) || !isChampion(def.id) || !mayPick(m, p, def.id)) continue;
    const s = botScore(m, p, def, rng);
    if (s > bestScore) {
      bestScore = s;
      best = def.id;
    }
  }
  return best;
}

// The champions this coach may ban, the most worth banning first: the strongest in simulations, then
// the dearest.
export function banOrder(m: MatchState, p: PlayerState): string[] {
  const gone = taken(m);
  const open = CHAMPIONS.filter((id) => !gone.has(id) && mayBan(m, p, id));
  const rank = (id: string) => {
    const strong = BAN_SUGGEST.indexOf(id);
    return strong >= 0 ? strong - 100 : -(unitDef(id)?.cost ?? 0);
  };
  return open.sort((a, b) => rank(a) - rank(b) || CHAMPIONS.indexOf(a) - CHAMPIONS.indexOf(b));
}

function botBan(m: MatchState, p: PlayerState): void {
  if (p.ban) return;
  const gone = taken(m);
  // A recorded coach bans what its player banned, if it is still open.
  const recorded = p.rec?.ban;
  if (recorded && isChampion(recorded) && !gone.has(recorded)) {
    p.ban = recorded;
    m.bans.push(recorded);
    return;
  }
  const rng = botRng(m, p, 11);
  // One of the three most worth banning.
  const dear = banOrder(m, p).slice(0, 3);
  if (dear.length === 0) return;
  const id = dear[rng.int(dear.length)];
  p.ban = id;
  m.bans.push(id);
}

function addChamp(p: PlayerState, id: string): void {
  p.champs.push(id);
  p.gear.push([]);
}

function autoPick(m: MatchState, p: PlayerState): void {
  // A recorded coach takes its player's champions while they are open.
  const gone = taken(m);
  const recorded = p.rec?.champs.find((c) => isChampion(c) && !gone.has(c));
  const id = recorded ?? bestOpen(m, p, 100 + m.pickTurn);
  if (id) addChamp(p, id);
}

// The champion with fewer items.
function leastGeared(p: PlayerState): number {
  return (p.gear[0]?.length ?? 99) <= (p.gear[1]?.length ?? 99) ? 0 : 1;
}

// Gives an offered item to one of the coach's champions (another one if that one is full). Answers
// the item given ("" if none).
function takeItem(p: PlayerState, i: number, champ: number): string {
  const item = p.offer[i];
  p.offer = [];
  if (!item || !p.champs[champ]) return "";
  let to = champ;
  if ((p.gear[to] ?? []).length >= MAX_ITEMS) to = p.gear.findIndex((g) => g.length < MAX_ITEMS);
  if (to < 0) return "";
  p.gear[to] = [...(p.gear[to] ?? []), item];
  p.taken = item;
  return item;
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
      if (!mayBan(m, p, action.id)) throw new RuleError("notTheirs");
      p.ban = action.id;
      m.bans.push(action.id);
      return;
    }
    case "pick": {
      if (m.phase !== "pick") throw new RuleError("notNow");
      if (picker(m)?.id !== p.id || p.champs.length !== picksBefore(m.pickTurn)) throw new RuleError("notYourTurn");
      if (typeof action.id !== "string" || !isChampion(action.id)) throw new RuleError("badAction");
      if (taken(m).has(action.id)) throw new RuleError("taken");
      if (!mayPick(m, p, action.id)) throw new RuleError("notOwned");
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

// The champions a bot owns: the starters plus a seeded handful of the others (the same for every bot
// of the match, so the enemy team's roster reads as one).
function botRoster(m: MatchState): string[] {
  const extra = m.mode === "expedition" ? BOT_EXTRA_PER_STAGE * ((m.stage ?? 1) - 1) : BOT_EXTRA;
  const rest = CHAMPIONS.filter((id) => !STARTER_CHAMPIONS.includes(id));
  const rng = new Rng(hash(m.seed, 23));
  const chosen: string[] = [];
  while (chosen.length < extra && rest.length > 0) chosen.push(rest.splice(rng.int(rest.length), 1)[0]);
  return CHAMPIONS.filter((id) => STARTER_CHAMPIONS.includes(id) || chosen.includes(id));
}

// Fills the empty seats: recorded coaches first (never anyone's own record), then plain bots.
function seatBots(m: MatchState): void {
  const roster = botRoster(m);
  const used = new Set(m.players.map((p) => p.name));
  const mine = new Set(humans(m).map((p) => hashText(p.id)));
  const records = (m.ghosts ?? []).filter((g) => !mine.has(g.key) && !used.has(g.name));
  const rng = new Rng(hash(m.seed, 7));
  const names = BOT_NAMES.filter((n) => !used.has(n));
  while (m.players.length < MAX_PLAYERS) {
    const seat = m.players.length;
    const team: 0 | 1 = seat < 2 ? 0 : 1;
    const rec = records.shift();
    if (rec) {
      const p = blankPlayer(`rec-${seat}`, rec.name, true, team);
      p.rec = rec;
      // A recorded coach also owns what its player took, at the levels and stars it had.
      p.own = [...roster, ...rec.champs.filter((c) => isChampion(c) && !roster.includes(c))];
      const lv = cleanLevels(rec.levels);
      if (lv) p.levels = lv;
      const st = cleanStars(rec.stars);
      if (st) p.stars = st;
      m.players.push(p);
      used.add(rec.name);
      continue;
    }
    const name = names.splice(rng.int(names.length), 1)[0] ?? `Bot ${seat + 1}`;
    const bot = blankPlayer(`bot-${seat}`, name, true, team);
    bot.own = [...roster];
    m.players.push(bot);
  }
  // The records not seated are not needed any more.
  delete m.ghosts;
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

// The recorded play of a seat for this set (or its last set, for a longer match than recorded).
function recordedSet(p: PlayerState, round: number): SetLog | undefined {
  const sets = p.rec?.sets ?? [];
  return sets[round - 1] ?? sets[sets.length - 1];
}

function beginBattle(m: MatchState, now: number): void {
  for (const p of m.players) {
    p.taken = "";
    const plan = recordedSet(p, m.round);
    // Bots (and absent coaches) pick an order for the set; a recorded coach gives its player's.
    if (plan && TACTICS.includes(plan.tactic)) p.tactic = plan.tactic;
    else if (p.bot || p.gone) p.tactic = TACTICS[botRng(m, p, 700 + m.round).int(TACTICS.length)];
    if (p.offer.length > 0) {
      // A recorded coach takes its player's item if offered; bots a random one; anyone who let the
      // clock run out their first one.
      const wanted = plan ? p.offer.indexOf(plan.item) : -1;
      const i = wanted >= 0 ? wanted : p.bot || p.gone ? botRng(m, p, 900 + m.round).int(p.offer.length) : 0;
      takeItem(p, i, leastGeared(p));
    }
  }
  // A later expedition stage: the enemy coaches' champions come with items of their own.
  if (m.mode === "expedition" && (m.stage ?? 1) >= EXPEDITION_ITEMS_FROM) {
    // One more item every EXPEDITION_ITEMS_EVERY stages.
    const want = Math.min(MAX_ITEMS, Math.floor(((m.stage ?? 1) - EXPEDITION_ITEMS_FROM) / EXPEDITION_ITEMS_EVERY) + 1);
    for (const p of teamOf(m, 1)) {
      const rng = botRng(m, p, 1300 + m.round);
      p.gear = p.gear.map((g) => {
        const out = g.slice();
        while (out.length < want) out.push(FINISHED_ITEMS[rng.int(FINISHED_ITEMS.length)]);
        return out;
      });
    }
  }
  // What every coach did this set, for the record kept of the match.
  for (const p of m.players) p.log = [...(p.log ?? []), { tactic: p.tactic, item: p.taken ?? "" }];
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
  if (m.score[0] >= setsToWin(m) || m.score[1] >= setsToWin(m)) {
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
  if (m.phase === "ban") {
    return banOrder(m, p).slice(0, 3).map((id) => ({ id, reason: "strong" as const }));
  }
  // Only champions this coach may pick.
  const open = CHAMPIONS.filter((id) => !gone.has(id) && mayPick(m, p, id));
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
