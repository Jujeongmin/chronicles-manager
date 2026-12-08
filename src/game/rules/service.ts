import { hashText } from "./rng";
import { CHAMP_LEVEL_MAX, CHAMPIONS, cleanLevels, cleanStars, EXPEDITION_LIVES, isChampion, rankDelta, RuleError, STARTER_CHAMPIONS, type Ghost, type MatchState, type PlayerState, type SetLog } from "./match";
import { unitDef, type Cost } from "./units";

// Accounts: names, rank points and the season ladder, gold and the champions bought with it, champion
// mastery, the expedition run and the recorded coaches other players meet, against a small storage
// interface that server/src/server.ts backs with Verse8's stores, the offline mode with localStorage,
// the tests with a map. Matches themselves live in match.ts.

export const START_RATING = 1000;
export const LADDER_SHOWN = 50;
// How many paid-out matches an account remembers, so none is paid twice.
const SETTLED_KEPT = 20;
const LADDER = "ladder";
const NAMES = "names";
// Best expedition stage per account, for the expedition ranking.
const EXPEDITIONS = "expeditions";
// One recorded coach per account (its latest ranked match), for others to meet in empty seats.
export const RECORDS = "records";

// Gold for a ranked match (win, loss) and for an expedition stage won (base + per stage; a lost stage
// pays nothing). Kept slow on purpose: about eight ranked matches buy a first champion, some 190 all
// twelve; an expedition pays about as much per minute as ranked play.
export const GOLD_RANKED_WIN = 50;
export const GOLD_RANKED_LOSS = 20;
export const GOLD_STAGE_BASE = 10;
export const GOLD_STAGE_STEP = 5;
const GOLD_STAGE_LOSS = 0;

// Price of a champion by its unit's cost.
const PRICE: Record<Cost, number> = { 1: 300, 2: 300, 3: 400, 4: 550, 5: 700 };

export function championPrice(id: string): number {
  const def = unitDef(id);
  return def ? PRICE[def.cost] : 0;
}

// Gold to raise an owned champion to the next level: from level 1 to 2, 2 to 3, and so on up to
// CHAMP_LEVEL_MAX (match.ts, which also holds what a level is worth in a fight).
export const LEVEL_PRICE = [100, 200, 300, 400];

// The price of the next level for a champion at this level (0 when it is at the most).
export function levelPrice(level: number): number {
  return level >= CHAMP_LEVEL_MAX ? 0 : LEVEL_PRICE[Math.max(1, level) - 1] ?? 0;
}

export interface Row extends Record<string, unknown> {
  __id: string;
}

export interface Store {
  getUser(account: string): Promise<Record<string, unknown>>;
  setUser(account: string, patch: Record<string, unknown>): Promise<void>;
  add(collection: string, row: Record<string, unknown>): Promise<string>;
  // Merges the fields given into the row.
  update(collection: string, id: string, row: Record<string, unknown>): Promise<void>;
  get(collection: string, id: string): Promise<Row | null>;
  findBy(collection: string, field: string, value: string, limit: number): Promise<Row[]>;
  topBy(collection: string, field: string, limit: number): Promise<Row[]>;
  lock<T>(key: string, fn: () => Promise<T>): Promise<T>;
}

export interface Expedition {
  // The stage to play next (1-based); 0 when no run is under way.
  stage: number;
  lives: number;
  // The highest stage ever cleared.
  best: number;
}

export interface Profile {
  name: string;
  // False until the player picks a name; the generated one is used meanwhile.
  named: boolean;
  rating: number;
  bestPlace: number;
  games: number;
  wins: number;
  gold: number;
  // Champions this account may pick: the starters and those bought.
  owned: string[];
  // Levels of owned champions above 1.
  levels: Record<string, number>;
  expedition: Expedition;
  // How often this account's recorded coach played in other players' matches, and won.
  recPlays: number;
  recWins: number;
}

export interface LadderRow {
  name: string;
  rating: number;
  bestPlace: number;
  games: number;
  mine: boolean;
}

export interface ExpeditionRow {
  name: string;
  best: number;
  mine: boolean;
}

export interface MatchResult {
  place: number;
  delta: number;
  rating: number;
  gold?: number;
  mode?: "ranked" | "expedition";
  // Expedition: the stage played, and the run as it stands after it.
  stage?: number;
  expedition?: Expedition;
}

const ADJECTIVES = ["Red", "Blue", "Black", "Silver", "Golden", "Frost", "Storm", "Quiet", "Wild", "Bright", "Sleepy", "Roaming"];
const NOUNS = ["Raven", "Wolf", "Valkyrie", "Giant", "Dwarf", "Serpent", "Eagle", "Shield", "Axe", "Rune", "Wraith", "Stag"];

// Until a player picks a name, one comes from the account, so no account id is ever on screen.
export function defaultName(account: string): string {
  const h = hashText(account);
  return `${ADJECTIVES[h % ADJECTIVES.length]}${NOUNS[(h >>> 8) % NOUNS.length]}${100 + ((h >>> 16) % 900)}`;
}

// Words a name may not contain, compared after removing spaces and symbols and lower-casing.
const BLOCKED = ["admin", "운영자", "관리자", "gm", "verse8", "anthropic", "시발", "씨발", "병신", "fuck", "shit", "nigger", "섹스", "sex", "좆", "개새"];

export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") throw new RuleError("badName");
  const name = raw.normalize("NFC").trim();
  if (!/^[가-힣A-Za-z0-9]{2,12}$/.test(name)) throw new RuleError("badName");
  const flat = name.toLowerCase();
  if (BLOCKED.some((w) => flat.includes(w))) throw new RuleError("nameBlocked");
  return name;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

// The champions an account owns: the starters and the ones bought.
export function ownedOf(u: Record<string, unknown>): string[] {
  const bought = new Set(strings(u.bought));
  return CHAMPIONS.filter((id) => STARTER_CHAMPIONS.includes(id) || bought.has(id));
}

// The levels of an account's owned champions (above 1).
export function levelsOf(u: Record<string, unknown>): Record<string, number> {
  const owned = ownedOf(u);
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(cleanLevels(u.levels) ?? {})) if (owned.includes(id)) out[id] = n;
  return out;
}

function expeditionOf(u: Record<string, unknown>): Expedition {
  const stage = Math.max(0, Math.floor(num(u.expStage, 0)));
  return { stage, lives: stage > 0 ? Math.max(0, num(u.expLives, EXPEDITION_LIVES)) : 0, best: Math.max(0, num(u.expBest, 0)) };
}

// The profile in an account's stored state (for a caller that has already read it). The counts of the
// account's recorded coach live on its record row; a caller that has it passes it in.
export function profileOf(account: string, u: Record<string, unknown>, record?: Row | null): Profile {
  return {
    name: typeof u.name === "string" ? u.name : defaultName(account),
    named: typeof u.name === "string",
    rating: num(u.rating, START_RATING),
    bestPlace: num(u.bestPlace, 0),
    games: num(u.games, 0),
    wins: num(u.wins, 0),
    gold: Math.max(0, num(u.gold, 0)),
    owned: ownedOf(u),
    levels: levelsOf(u),
    expedition: expeditionOf(u),
    recPlays: num(record?.plays, 0),
    recWins: num(record?.wins, 0),
  };
}

// The matches already paid out to this account (most recent last).
function paidMatches(u: Record<string, unknown>): string[] {
  return strings(u.settled);
}

// A coach's play in a finished match, as a record others can meet. Null when there is nothing worth
// keeping (no full draft, or the coach gave up). A coach who let the ban run out leaves no ban: the
// record then bans like a bot.
function recordOf(p: PlayerState, name: string, rating: number): Omit<Ghost, "id"> | null {
  if (p.surrendered || p.champs.length < 2) return null;
  const sets: SetLog[] = (p.log ?? []).map((s) => ({ tactic: s.tactic, item: s.item }));
  const champs = p.champs.slice(0, 2);
  const levels: Record<string, number> = {};
  for (const id of champs) if ((p.levels?.[id] ?? 1) > 1) levels[id] = p.levels?.[id] ?? 1;
  const stars: Record<string, number> = {};
  for (const id of champs) if ((p.stars?.[id] ?? 0) > 0) stars[id] = p.stars?.[id] ?? 0;
  return { key: hashText(p.id), name, rating, ban: p.ban ?? "", champs, sets, levels, stars };
}

export class AccountService {
  constructor(
    private readonly store: Store,
    private readonly now: () => number,
  ) {}

  async profile(account: string): Promise<Profile> {
    const u = await this.store.getUser(account);
    const record = typeof u.recordRow === "string" ? await this.store.get(RECORDS, u.recordRow).catch(() => null) : null;
    return profileOf(account, u, record);
  }

  async name(account: string): Promise<string> {
    return (await this.profile(account)).name;
  }

  // Names are unique, case-insensitively: one row per name in NAMES, claimed under a lock.
  async setName(account: string, raw: unknown): Promise<Profile> {
    const name = cleanName(raw);
    const key = name.toLowerCase();
    await this.store.lock("names", async () => {
      const taken = await this.store.findBy(NAMES, "key", key, 1);
      if (taken.length > 0 && taken[0].account !== account) throw new RuleError("nameTaken");
      const u = await this.store.getUser(account);
      let nameRow = typeof u.nameRow === "string" ? u.nameRow : "";
      if (nameRow) await this.store.update(NAMES, nameRow, { key, account });
      else nameRow = await this.store.add(NAMES, { key, account });
      await this.store.setUser(account, { name, nameRow });
    });
    // The ladder rows show the name too. Under the player's lock, like a result being paid out, so
    // neither writes over the other's numbers.
    await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const p = profileOf(account, u);
      if (typeof u.ladderId === "string") {
        await this.store.update(LADDER, u.ladderId, { account, name: p.name, rating: p.rating, bestPlace: p.bestPlace, games: p.games, at: this.now() });
      }
      if (typeof u.expRow === "string") await this.store.update(EXPEDITIONS, u.expRow, { name: p.name });
      if (typeof u.recordRow === "string") await this.store.update(RECORDS, u.recordRow, { name: p.name });
    });
    return this.profile(account);
  }

  async ladder(account: string): Promise<LadderRow[]> {
    const rows = await this.store.topBy(LADDER, "rating", LADDER_SHOWN);
    return rows.map((r) => ({ name: String(r.name), rating: num(r.rating, 0), bestPlace: num(r.bestPlace, 0), games: num(r.games, 0), mine: r.account === account }));
  }

  async expeditionLadder(account: string): Promise<ExpeditionRow[]> {
    const rows = await this.store.topBy(EXPEDITIONS, "best", LADDER_SHOWN);
    return rows.map((r) => ({ name: String(r.name), best: num(r.best, 0), mine: r.account === account }));
  }

  // Buys a champion with gold.
  async buy(account: string, id: unknown): Promise<Profile> {
    if (typeof id !== "string" || !isChampion(id)) throw new RuleError("badAction");
    await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      if (ownedOf(u).includes(id)) throw new RuleError("alreadyOwned");
      const price = championPrice(id);
      const gold = Math.max(0, num(u.gold, 0));
      if (gold < price) throw new RuleError("noGold");
      await this.store.setUser(account, { gold: gold - price, bought: [...strings(u.bought), id] });
    });
    return this.profile(account);
  }

  // Raises an owned champion one level with gold.
  async upgrade(account: string, id: unknown): Promise<Profile> {
    if (typeof id !== "string" || !isChampion(id)) throw new RuleError("badAction");
    await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      if (!ownedOf(u).includes(id)) throw new RuleError("notOwned");
      const levels = levelsOf(u);
      const level = levels[id] ?? 1;
      if (level >= CHAMP_LEVEL_MAX) throw new RuleError("maxLevel");
      const price = levelPrice(level);
      const gold = Math.max(0, num(u.gold, 0));
      if (gold < price) throw new RuleError("noGold");
      await this.store.setUser(account, { gold: gold - price, levels: { ...levels, [id]: level + 1 } });
    });
    return this.profile(account);
  }

  // Starts an expedition run if none is under way, and answers the run.
  async startExpedition(account: string): Promise<Expedition> {
    return this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const run = expeditionOf(u);
      if (run.stage > 0 && run.lives > 0) return run;
      await this.store.setUser(account, { expStage: 1, expLives: EXPEDITION_LIVES });
      return { stage: 1, lives: EXPEDITION_LIVES, best: run.best };
    });
  }

  // Turns a finished match into rank points (ranked) or expedition progress, gold and mastery, once
  // per account and match; ranked coaches also leave a record of their play for others to meet, and
  // the recorded coaches who played in this match are counted on their records. Each account has its
  // own lock and rows, so the coaches are paid side by side.
  async settle(m: MatchState): Promise<void> {
    const due = m.players.filter((p) => !p.bot && p.place !== 0);
    const recs = m.players.filter((p) => p.rec);
    await Promise.all([...due.map((p) => this.settleOne(m, p)), ...recs.map((p) => this.countRecord(m, p))]);
  }

  private countRecord(m: MatchState, p: PlayerState): Promise<void> {
    const id = p.rec?.id ?? "";
    if (!id) return Promise.resolve();
    return this.store.lock(`record:${id}`, async () => {
      const row = await this.store.get(RECORDS, id).catch(() => null);
      if (!row) return;
      // The same match is not counted twice on a record.
      const seen = strings(row.seen);
      if (seen.includes(m.id)) return;
      await this.store.update(RECORDS, id, {
        plays: num(row.plays, 0) + 1,
        wins: num(row.wins, 0) + (m.winner === p.team ? 1 : 0),
        seen: [...seen, m.id].slice(-SETTLED_KEPT),
      });
    });
  }

  private settleOne(m: MatchState, p: PlayerState): Promise<void> {
    const account = p.id;
    const place = p.place;
    const won = place === 1;
    return this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const paid = paidMatches(u);
      if (u.lastMatch === m.id || paid.includes(m.id)) return;
      const name = typeof u.name === "string" ? u.name : defaultName(account);
      const patch: Record<string, unknown> = { lastMatch: m.id, settled: [...paid, m.id].slice(-SETTLED_KEPT) };
      // The match is over: it is no longer one to come back to after a refresh (see resume in server.ts).
      if (u.activeRoom === m.id) {
        patch.activeRoom = "";
        patch.activeAt = 0;
      }
      let rating = num(u.rating, START_RATING);
      let delta = 0;
      let gold = 0;
      const result: MatchResult = { place, delta: 0, rating };
      if (m.mode === "expedition") {
        const stage = m.stage ?? 1;
        const run = expeditionOf(u);
        // Only the stage the run is at moves it on and pays (an old stage played again does neither).
        if (run.stage === stage && run.lives > 0) {
          gold = won ? GOLD_STAGE_BASE + GOLD_STAGE_STEP * stage : GOLD_STAGE_LOSS;
          if (won) {
            run.stage = stage + 1;
            if (stage > run.best) {
              run.best = stage;
              const row = { account, name, best: stage, at: this.now() };
              let expRow = typeof u.expRow === "string" ? u.expRow : "";
              if (expRow) await this.store.update(EXPEDITIONS, expRow, row);
              else expRow = await this.store.add(EXPEDITIONS, row);
              patch.expRow = expRow;
            }
          } else {
            run.lives -= 1;
            if (run.lives <= 0) run.stage = 0;
          }
          patch.expStage = run.stage;
          patch.expLives = run.lives;
          patch.expBest = run.best;
        }
        // The stage's room is spent: the next stage gets a new one (see startExpedition in server.ts).
        if (u.expRoom === m.id) patch.expRoom = "";
        result.mode = "expedition";
        result.stage = stage;
        result.expedition = { stage: run.stage, lives: run.stage > 0 ? run.lives : 0, best: run.best };
      } else {
        delta = rankDelta(place);
        rating = Math.max(0, rating + delta);
        gold = won ? GOLD_RANKED_WIN : GOLD_RANKED_LOSS;
        const bestPlace = num(u.bestPlace, 0) === 0 ? place : Math.min(num(u.bestPlace, 0), place);
        const games = num(u.games, 0) + 1;
        const wins = num(u.wins, 0) + (won ? 1 : 0);
        const row = { account, name, rating, bestPlace, games, at: this.now() };
        let ladderId = typeof u.ladderId === "string" ? u.ladderId : "";
        if (ladderId) await this.store.update(LADDER, ladderId, row);
        else ladderId = await this.store.add(LADDER, row);
        Object.assign(patch, { rating, bestPlace, games, wins, ladderId });
        // This coach's play becomes the record others meet (replacing the last one; its counts stay).
        const rec = recordOf(p, name, rating);
        if (rec) {
          const fields = { account, ...rec, at: this.now() };
          let recordRow = typeof u.recordRow === "string" ? u.recordRow : "";
          if (recordRow) await this.store.update(RECORDS, recordRow, fields);
          else recordRow = await this.store.add(RECORDS, { ...fields, plays: 0, wins: 0 });
          patch.recordRow = recordRow;
        }
        result.mode = "ranked";
      }
      patch.gold = Math.max(0, num(u.gold, 0)) + gold;
      result.delta = delta;
      result.rating = rating;
      result.gold = gold;
      patch.lastResult = result;
      await this.store.setUser(account, patch);
    });
  }

  async lastResult(account: string, matchId: string): Promise<MatchResult | null> {
    const u = await this.store.getUser(account);
    if (u.lastMatch !== matchId) return null;
    return (u.lastResult as MatchResult | undefined) ?? null;
  }
}

// A record row as a recorded coach for a match, or null if the row is not a usable record.
export function ghostOf(row: Row): Ghost | null {
  const champs = strings(row.champs).filter(isChampion);
  const ban = typeof row.ban === "string" ? row.ban : "";
  if (champs.length < 2 || typeof row.name !== "string") return null;
  const sets: SetLog[] = Array.isArray(row.sets)
    ? (row.sets as unknown[]).map((s) => s as Partial<SetLog>).filter((s) => typeof s?.tactic === "string").map((s) => ({ tactic: s.tactic as SetLog["tactic"], item: typeof s.item === "string" ? s.item : "" }))
    : [];
  const levels = cleanLevels(row.levels);
  const stars = cleanStars(row.stars);
  return { id: row.__id, key: num(row.key, 0), name: row.name, rating: num(row.rating, START_RATING), ban, champs, sets, ...(levels ? { levels } : {}), ...(stars ? { stars } : {}) };
}
