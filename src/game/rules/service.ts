import {
  AD_DAILY, AD_KINDS, addFreeChest, CHEST_KINDS, chestSeed, CHESTS, freeChests, kstDay, LEVEL_MAX, levelCost, PREMIUM_BUNDLE, PRODUCTS, rollChest,
  STAR_COST, STAR_MAX, takeFreeChest, UNLOCK_SHARDS, type AdKind, type ChestKind, type ChestRoll, type ProductId,
} from "./economy";
import { ATTENDANCE, attendanceOf, bumpMission, MISSION_REWARD, missionDone, missionsOf, rerollMission, type Mission, type MissionKey } from "./daily";
import { FUNNEL_STEPS, funnelMark, type FunnelStep } from "./funnel";
import { hashText } from "./rng";
import { CHAMPIONS, cleanLevels, cleanStars, EXPEDITION_LIVES, isChampion, rankDelta, RuleError, STARTER_CHAMPIONS, type Ghost, type MatchState, type PlayerState, type SetLog } from "./match";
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

// Gold for the next level of a champion at this level (0 at the most). From level 5 a level also
// costs shards: see levelCost in economy.ts.
export function levelPrice(level: number): number {
  return levelCost(level).gold;
}

// Kept per account so a purchase or an ad is never paid twice.
const IDS_KEPT = 50;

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
  // Levels of owned champions above 1, and their stars.
  levels: Record<string, number>;
  stars: Record<string, number>;
  // The paid currency (VX Shop), and shards per champion.
  crystals: number;
  shards: Record<string, number>;
  // The champion most chest shards go to ("" for none).
  shardTarget: string;
  freeChest: { ready: number; nextAt: number };
  // Premium chests opened since the last champion unlocked by one.
  pity: number;
  // The first-purchase pack has been bought.
  firstPack: boolean;
  // Rewarded ads left today, per kind.
  adsLeft: Record<AdKind, number>;
  // Today's three missions, and which of the seven attendance days is next and whether it is ready.
  missions: Mission[];
  attendance: { step: number; ready: boolean };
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
  // The gold was doubled by a rewarded ad.
  adDoubled?: boolean;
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

// Whole positive numbers per champion (shards).
function counts(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [id, n] of Object.entries(value as Record<string, unknown>)) {
    if (isChampion(id) && typeof n === "number" && Number.isFinite(n) && n >= 1) out[id] = Math.floor(n);
  }
  return out;
}

// The stars of an account's owned champions.
export function starsOf(u: Record<string, unknown>): Record<string, number> {
  const owned = ownedOf(u);
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(cleanStars(u.stars) ?? {})) if (owned.includes(id)) out[id] = n;
  return out;
}

function targetOf(u: Record<string, unknown>): string {
  return typeof u.shardTarget === "string" && isChampion(u.shardTarget) ? u.shardTarget : "";
}

function freeChestOf(u: Record<string, unknown>, now: number): { ready: number; nextAt: number } {
  return freeChests(num(u.freeBank, 1), num(u.freeFrom, 0), now);
}

// Rewarded ads used today, per kind (none when the stored day is not today).
function adCountsOf(u: Record<string, unknown>, now: number): Record<AdKind, number> {
  const out: Record<AdKind, number> = { gold2x: 0, chestSkip: 0, expLife: 0, missionReroll: 0 };
  if (num(u.adDay, -1) !== kstDay(now) || !u.adCounts || typeof u.adCounts !== "object") return out;
  const stored = u.adCounts as Record<string, unknown>;
  for (const kind of AD_KINDS) out[kind] = Math.max(0, num(stored[kind], 0));
  return out;
}

function adsLeftOf(u: Record<string, unknown>, now: number): Record<AdKind, number> {
  const used = adCountsOf(u, now);
  const out = { ...used };
  for (const kind of AD_KINDS) out[kind] = Math.max(0, AD_DAILY[kind] - used[kind]);
  return out;
}

// What a purchase, a chest or a level spends and pays, gathered before it is written in one patch.
interface Wallet {
  gold: number;
  crystals: number;
  shards: Record<string, number>;
  bought: string[];
  pity: number;
}

function walletOf(u: Record<string, unknown>): Wallet {
  return { gold: Math.max(0, num(u.gold, 0)), crystals: Math.max(0, num(u.crystals, 0)), shards: counts(u.shards), bought: strings(u.bought), pity: Math.max(0, Math.floor(num(u.pity, 0))) };
}

function walletPatch(w: Wallet): Record<string, unknown> {
  return { gold: w.gold, crystals: w.crystals, shards: w.shards, bought: w.bought, pity: w.pity };
}

function owns(w: Wallet, id: string): boolean {
  return STARTER_CHAMPIONS.includes(id) || w.bought.includes(id);
}

// Adds shards; a champion not owned whose shards reach UNLOCK_SHARDS is unlocked with them.
function addShards(w: Wallet, add: Record<string, number>): void {
  for (const [id, n] of Object.entries(add)) {
    if (!isChampion(id) || n <= 0) continue;
    let have = (w.shards[id] ?? 0) + n;
    if (!owns(w, id) && have >= UNLOCK_SHARDS) {
      have -= UNLOCK_SHARDS;
      w.bought = [...w.bought, id];
    }
    if (have > 0) w.shards[id] = have;
    // 0, not deleted: a store that merges nested maps would keep a deleted key's old value.
    else w.shards[id] = 0;
  }
}

// Opens `count` chests of a kind into the wallet (paid for already), one seed for all.
function openInto(w: Wallet, kind: ChestKind, count: number, seed: number, target: string): ChestRoll[] {
  const rolls: ChestRoll[] = [];
  for (let i = 0; i < count; i++) {
    const notOwned = CHAMPIONS.filter((id) => !owns(w, id));
    const { roll, pity } = rollChest(kind, chestSeed(seed, i), target, notOwned, w.pity, CHAMPIONS);
    w.pity = pity;
    w.gold += roll.gold;
    if (roll.unlocked && !owns(w, roll.unlocked)) w.bought = [...w.bought, roll.unlocked];
    addShards(w, roll.shards);
    rolls.push(roll);
  }
  return rolls;
}

function expeditionOf(u: Record<string, unknown>): Expedition {
  const stage = Math.max(0, Math.floor(num(u.expStage, 0)));
  return { stage, lives: stage > 0 ? Math.max(0, num(u.expLives, EXPEDITION_LIVES)) : 0, best: Math.max(0, num(u.expBest, 0)) };
}

// The profile in an account's stored state (for a caller that has already read it). The counts of the
// account's recorded coach live on its record row; a caller that has it passes it in.
export function profileOf(account: string, u: Record<string, unknown>, record: Row | null | undefined, now: number): Profile {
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
    stars: starsOf(u),
    crystals: Math.max(0, num(u.crystals, 0)),
    shards: counts(u.shards),
    shardTarget: targetOf(u),
    freeChest: freeChestOf(u, now),
    pity: Math.max(0, Math.floor(num(u.pity, 0))),
    firstPack: u.firstPack === true,
    adsLeft: adsLeftOf(u, now),
    missions: todaysMissions(account, u, now),
    attendance: attendanceOf(num(u.attDay, -1), num(u.attCount, 0), kstDay(now)),
    expedition: expeditionOf(u),
    recPlays: num(record?.plays, 0),
    recWins: num(record?.wins, 0),
  };
}

function todaysMissions(account: string, u: Record<string, unknown>, now: number): Mission[] {
  return missionsOf(u.missions, num(u.missionDay, -1), kstDay(now), account);
}

// The user fields for today's missions with these counted.
function missionPatch(account: string, u: Record<string, unknown>, now: number, add: [MissionKey, number][]): Record<string, unknown> {
  let list = todaysMissions(account, u, now);
  for (const [key, n] of add) list = bumpMission(list, key, n);
  return { missionDay: kstDay(now), missions: list };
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
  // `verifyAd` asks whether a rewarded ad was watched to the end: true or false, or null when it
  // cannot tell (then the daily limits alone bound what an ad pays).
  constructor(
    private readonly store: Store,
    private readonly now: () => number,
    private readonly verifyAd?: (requestId: string) => Promise<boolean | null>,
  ) {}

  async profile(account: string): Promise<Profile> {
    const u = await this.store.getUser(account);
    const record = typeof u.recordRow === "string" ? await this.store.get(RECORDS, u.recordRow).catch(() => null) : null;
    return profileOf(account, u, record, this.now());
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
      const p = profileOf(account, u, null, this.now());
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

  // Raises an owned champion one level with gold (and from level 5 its shards).
  async upgrade(account: string, id: unknown): Promise<Profile> {
    if (typeof id !== "string" || !isChampion(id)) throw new RuleError("badAction");
    await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      if (!ownedOf(u).includes(id)) throw new RuleError("notOwned");
      const levels = levelsOf(u);
      const level = levels[id] ?? 1;
      if (level >= LEVEL_MAX) throw new RuleError("maxLevel");
      const cost = levelCost(level);
      const w = walletOf(u);
      if (w.gold < cost.gold) throw new RuleError("noGold");
      if ((w.shards[id] ?? 0) < cost.shards) throw new RuleError("noShards");
      w.gold -= cost.gold;
      w.shards[id] = (w.shards[id] ?? 0) - cost.shards;
      if (w.shards[id] <= 0) w.shards[id] = 0;
      await this.store.setUser(account, { gold: w.gold, shards: w.shards, levels: { ...levels, [id]: level + 1 }, ...missionPatch(account, u, this.now(), [["grow", 1]]) });
    });
    return this.profile(account);
  }

  // Gives an owned champion its next star for shards.
  async awaken(account: string, id: unknown): Promise<Profile> {
    if (typeof id !== "string" || !isChampion(id)) throw new RuleError("badAction");
    await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      if (!ownedOf(u).includes(id)) throw new RuleError("notOwned");
      const stars = starsOf(u);
      const now = stars[id] ?? 0;
      if (now >= STAR_MAX) throw new RuleError("maxStars");
      const shards = counts(u.shards);
      const cost = STAR_COST[now];
      if ((shards[id] ?? 0) < cost) throw new RuleError("noShards");
      shards[id] -= cost;
      if (shards[id] <= 0) shards[id] = 0;
      await this.store.setUser(account, { shards, stars: { ...stars, [id]: now + 1 }, ...missionPatch(account, u, this.now(), [["grow", 1]]) });
    });
    return this.profile(account);
  }

  // The champion most chest shards go to ("" for none).
  async setShardTarget(account: string, id: unknown): Promise<Profile> {
    if (id !== "" && (typeof id !== "string" || !isChampion(id))) throw new RuleError("badAction");
    await this.store.lock(`player:${account}`, async () => {
      await this.store.setUser(account, { shardTarget: id });
    });
    return this.profile(account);
  }

  // Opens a chest (premium: one, or a bundle of eleven): pays for it and pays out what it rolled.
  // `seed` comes from the server (or the offline client), never from the player.
  async openChest(account: string, kind: unknown, bundle: unknown, seed: number): Promise<{ profile: Profile; rolls: ChestRoll[] }> {
    if (typeof kind !== "string" || !CHEST_KINDS.includes(kind as ChestKind)) throw new RuleError("badAction");
    const k = kind as ChestKind;
    const rolls = await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const now = this.now();
      const w = walletOf(u);
      const patch: Record<string, unknown> = {};
      let count = 1;
      if (k === "free") {
        const after = takeFreeChest(num(u.freeBank, 1), num(u.freeFrom, 0), now);
        if (!after) throw new RuleError("noChest");
        patch.freeBank = after.bank;
        patch.freeFrom = after.from;
      } else if (k === "normal") {
        const price = CHESTS.normal.price.gold ?? 0;
        if (w.gold < price) throw new RuleError("noGold");
        w.gold -= price;
      } else {
        const many = bundle === true;
        const price = many ? PREMIUM_BUNDLE.crystals : (CHESTS.premium.price.crystals ?? 0);
        if (w.crystals < price) throw new RuleError("noCrystals");
        w.crystals -= price;
        count = many ? PREMIUM_BUNDLE.count : 1;
      }
      const out = openInto(w, k, count, seed, targetOf(u));
      await this.store.setUser(account, { ...patch, ...walletPatch(w), ...missionPatch(account, u, now, [["chestOpen", count]]) });
      return out;
    });
    return { profile: await this.profile(account), rolls };
  }

  // Pays a rewarded ad watched to the end: `kind` says what for, `ref` which match (gold2x).
  async claimAd(account: string, kind: unknown, ref: unknown, requestId: unknown): Promise<Profile> {
    if (typeof kind !== "string" || !AD_KINDS.includes(kind as AdKind)) throw new RuleError("badAction");
    if (typeof requestId !== "string" || requestId.length < 1 || requestId.length > 128) throw new RuleError("badAction");
    const k = kind as AdKind;
    const used = strings((await this.store.getUser(account)).adRequestIds);
    if (used.includes(requestId)) throw new RuleError("adUsed");
    if (this.verifyAd && (await this.verifyAd(requestId)) === false) throw new RuleError("adNotVerified");
    await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const now = this.now();
      const ids = strings(u.adRequestIds);
      if (ids.includes(requestId)) throw new RuleError("adUsed");
      const today = adCountsOf(u, now);
      if (today[k] >= AD_DAILY[k]) throw new RuleError("adLimit");
      const patch: Record<string, unknown> = {};
      if (k === "gold2x") {
        const result = u.lastResult as MatchResult | undefined;
        if (typeof ref !== "string" || ref !== u.lastMatch || !result || (result.gold ?? 0) <= 0 || result.adDoubled) throw new RuleError("badAction");
        patch.gold = Math.max(0, num(u.gold, 0)) + (result.gold ?? 0);
        patch.lastResult = { ...result, adDoubled: true };
      } else if (k === "chestSkip") {
        const after = addFreeChest(num(u.freeBank, 1), num(u.freeFrom, 0), now);
        if (!after) throw new RuleError("chestFull");
        patch.freeBank = after.bank;
        patch.freeFrom = after.from;
      } else if (k === "missionReroll") {
        const list = rerollMission(todaysMissions(account, u, now), typeof ref === "number" ? ref : -1, hashText(requestId));
        if (!list) throw new RuleError("badAction");
        patch.missionDay = kstDay(now);
        patch.missions = list;
      } else {
        const runId = num(u.expRun, 0);
        if (num(u.expAdRun, -1) === runId) throw new RuleError("badAction");
        const run = expeditionOf(u);
        const lostAt = num(u.expLostAt, 0);
        if (run.stage > 0) patch.expLives = run.lives + 1;
        else if (lostAt > 0) {
          patch.expStage = lostAt;
          patch.expLives = 1;
          patch.expLostAt = 0;
        } else throw new RuleError("badAction");
        patch.expAdRun = runId;
      }
      today[k] += 1;
      patch.adDay = kstDay(now);
      patch.adCounts = today;
      patch.adRequestIds = [...ids, requestId].slice(-IDS_KEPT);
      await this.store.setUser(account, patch);
    });
    return this.profile(account);
  }

  // Pays a VX Shop purchase (from the server's purchase hook), once per purchase id.
  async grantPurchase(account: string, itemId: unknown, purchaseId: unknown, quantity: unknown = 1): Promise<Profile> {
    const pid = typeof purchaseId === "string" || typeof purchaseId === "number" ? String(purchaseId) : "";
    if (!pid) throw new RuleError("badAction");
    await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const ids = strings(u.vxPurchaseIds);
      if (ids.includes(pid)) return;
      const patch: Record<string, unknown> = { vxPurchaseIds: [...ids, pid].slice(-IDS_KEPT) };
      const product = typeof itemId === "string" && Object.prototype.hasOwnProperty.call(PRODUCTS, itemId) ? PRODUCTS[itemId as ProductId] : null;
      if (!product) {
        const notes = Array.isArray(u.unknownPurchases) ? (u.unknownPurchases as unknown[]) : [];
        patch.unknownPurchases = [...notes, { itemId: String(itemId), purchaseId: pid, at: this.now() }].slice(-IDS_KEPT);
        await this.store.setUser(account, patch);
        return;
      }
      const w = walletOf(u);
      // Several units in one purchase pay several times (at least one, at most 99).
      const units = typeof quantity === "number" && Number.isFinite(quantity) ? Math.max(1, Math.min(99, Math.floor(quantity))) : 1;
      w.crystals += product.crystals * units;
      // The first pack bought again pays its crystals only (it is sold once; this is a safety net).
      const again = product.once === true && u.firstPack === true;
      if (product.once) patch.firstPack = true;
      if (!again && product.premiumChests) openInto(w, "premium", product.premiumChests, hashText(`${account}:${pid}`), targetOf(u));
      await this.store.setUser(account, { ...patch, ...walletPatch(w) });
    });
    return this.profile(account);
  }

  // Starts an expedition run if none is under way, and answers the run.
  // Pays a finished daily mission (gold and a few crystals), once.
  async claimMission(account: string, index: unknown): Promise<Profile> {
    await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const now = this.now();
      const list = todaysMissions(account, u, now);
      if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= list.length) throw new RuleError("badAction");
      const m = list[index];
      if (m.claimed) throw new RuleError("missionClaimed");
      if (!missionDone(m)) throw new RuleError("missionNotDone");
      m.claimed = true;
      await this.store.setUser(account, {
        gold: Math.max(0, num(u.gold, 0)) + MISSION_REWARD.gold,
        crystals: Math.max(0, num(u.crystals, 0)) + MISSION_REWARD.crystals,
        missionDay: kstDay(now),
        missions: list,
      });
    });
    return this.profile(account);
  }

  // Pays today's attendance day (once a Korean day); a chest day opens a normal chest with `seed`,
  // which comes from the server (or the offline client), never from the player.
  async claimAttendance(account: string, seed: number): Promise<{ profile: Profile; rolls: ChestRoll[] }> {
    const rolls = await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const today = kstDay(this.now());
      const claimed = Math.max(0, Math.floor(num(u.attCount, 0)));
      const { step, ready } = attendanceOf(num(u.attDay, -1), claimed, today);
      if (!ready) throw new RuleError("attendanceTaken");
      const reward = ATTENDANCE[step];
      const w = walletOf(u);
      w.gold += reward.gold ?? 0;
      w.crystals += reward.crystals ?? 0;
      const out = reward.chest ? openInto(w, "normal", 1, seed, targetOf(u)) : [];
      await this.store.setUser(account, { ...walletPatch(w), attDay: today, attCount: claimed + 1 });
      return out;
    });
    return { profile: await this.profile(account), rolls };
  }

  async startExpedition(account: string): Promise<Expedition> {
    return this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const run = expeditionOf(u);
      if (run.stage > 0 && run.lives > 0) return run;
      await this.store.setUser(account, { expStage: 1, expLives: EXPEDITION_LIVES, expRun: num(u.expRun, 0) + 1, expLostAt: 0 });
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
      const counted: [MissionKey, number][] = [["playAny", 1]];
      const result: MatchResult = { place, delta: 0, rating };
      if (m.mode === "expedition") {
        const stage = m.stage ?? 1;
        const run = expeditionOf(u);
        // Only the stage the run is at moves it on and pays (an old stage played again does neither).
        if (run.stage === stage && run.lives > 0) {
          gold = won ? GOLD_STAGE_BASE + GOLD_STAGE_STEP * stage : GOLD_STAGE_LOSS;
          if (won) {
            counted.push(["expClear", 1]);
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
            if (run.lives <= 0) {
              // Remembered so a rewarded ad may give this run back (claimAd).
              patch.expLostAt = stage;
              run.stage = 0;
            }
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
        counted.push(["rankedPlay", 1]);
        if (won) counted.push(["rankedWin", 1]);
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
      Object.assign(patch, missionPatch(account, u, this.now(), counted));
      await this.store.setUser(account, patch);
    });
  }

  async lastResult(account: string, matchId: string): Promise<MatchResult | null> {
    const u = await this.store.getUser(account);
    if (u.lastMatch !== matchId) return null;
    return (u.lastResult as MatchResult | undefined) ?? null;
  }

  // Counts a first-time step of this account's path into today's tally (funnel.ts).
  async mark(account: string, step: FunnelStep): Promise<void> {
    const today = kstDay(this.now());
    const count = await this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const got = funnelMark(u.funnel, num(u.funnelDay, -1), today, step);
      if (got.count.length > 0 || u.funnelDay === undefined) await this.store.setUser(account, { funnel: got.flags, funnelDay: got.firstDay });
      return got.count;
    });
    if (count.length === 0) return;
    await this.store.lock("funnel", async () => {
      const key = `d${today}`;
      const [row] = await this.store.findBy("funnel", "key", key, 1);
      const patch: Record<string, number> = {};
      for (const s of count) patch[s] = num(row?.[s], 0) + 1;
      if (row) await this.store.update("funnel", row.__id, patch);
      else await this.store.add("funnel", { key, day: today, ...patch });
    });
  }

  // The last `days` days' tallies, newest first. Deployed collection writes lag about two seconds, so a
  // day may hold more than one row: they are summed.
  async funnelStats(days: number): Promise<{ day: number; counts: Partial<Record<FunnelStep, number>> }[]> {
    const n = Math.max(1, Math.min(60, Math.floor(days) || 1));
    const rows = await this.store.topBy("funnel", "day", n * 3);
    const out: { day: number; counts: Partial<Record<FunnelStep, number>> }[] = [];
    for (const r of rows) {
      const day = num(r.day, 0);
      let entry = out.find((e) => e.day === day);
      if (!entry) {
        entry = { day, counts: {} };
        out.push(entry);
      }
      for (const s of FUNNEL_STEPS) if (num(r[s], 0) > 0) entry.counts[s] = (entry.counts[s] ?? 0) + num(r[s], 0);
    }
    return out.slice(0, n);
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
