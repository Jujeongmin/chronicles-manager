import { hashText } from "./rng";
import { rankDelta, RuleError, type MatchState } from "./match";

// Accounts: names, rank points and the season ladder, against a small storage interface that
// server/src/server.ts backs with Verse8's stores, the offline mode with localStorage, the tests with
// a map. Matches themselves live in match.ts.

export const START_RATING = 1000;
export const LADDER_SHOWN = 50;
// How many paid-out matches an account remembers, so none is paid twice.
const SETTLED_KEPT = 20;
const LADDER = "ladder";
const NAMES = "names";

export interface Row extends Record<string, unknown> {
  __id: string;
}

export interface Store {
  getUser(account: string): Promise<Record<string, unknown>>;
  setUser(account: string, patch: Record<string, unknown>): Promise<void>;
  add(collection: string, row: Record<string, unknown>): Promise<string>;
  update(collection: string, id: string, row: Record<string, unknown>): Promise<void>;
  findBy(collection: string, field: string, value: string, limit: number): Promise<Row[]>;
  topBy(collection: string, field: string, limit: number): Promise<Row[]>;
  lock<T>(key: string, fn: () => Promise<T>): Promise<T>;
}

export interface Profile {
  name: string;
  // False until the player picks a name; the generated one is used meanwhile.
  named: boolean;
  rating: number;
  bestPlace: number;
  games: number;
  wins: number;
}

export interface LadderRow {
  name: string;
  rating: number;
  bestPlace: number;
  games: number;
  mine: boolean;
}

export interface MatchResult {
  place: number;
  delta: number;
  rating: number;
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

// The profile in an account's stored state (for a caller that has already read it).
export function profileOf(account: string, u: Record<string, unknown>): Profile {
  return {
    name: typeof u.name === "string" ? u.name : defaultName(account),
    named: typeof u.name === "string",
    rating: num(u.rating, START_RATING),
    bestPlace: num(u.bestPlace, 0),
    games: num(u.games, 0),
    wins: num(u.wins, 0),
  };
}

// The matches already paid out to this account (most recent last).
function paidMatches(u: Record<string, unknown>): string[] {
  return Array.isArray(u.settled) ? u.settled.filter((id): id is string => typeof id === "string") : [];
}

export class AccountService {
  constructor(
    private readonly store: Store,
    private readonly now: () => number,
  ) {}

  async profile(account: string): Promise<Profile> {
    return profileOf(account, await this.store.getUser(account));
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
    // The ladder row shows the name too. Under the player's lock, like a result being paid out, so
    // neither writes over the other's numbers.
    return this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const p = profileOf(account, u);
      if (typeof u.ladderId === "string") {
        await this.store.update(LADDER, u.ladderId, { account, name: p.name, rating: p.rating, bestPlace: p.bestPlace, games: p.games, at: this.now() });
      }
      return p;
    });
  }

  async ladder(account: string): Promise<LadderRow[]> {
    const rows = await this.store.topBy(LADDER, "rating", LADDER_SHOWN);
    return rows.map((r) => ({ name: String(r.name), rating: num(r.rating, 0), bestPlace: num(r.bestPlace, 0), games: num(r.games, 0), mine: r.account === account }));
  }

  // Turns a finished match into rank points, once per account and match. Each account has its own
  // lock and rows, so the coaches are paid side by side.
  async settle(m: MatchState): Promise<void> {
    const due = m.players.filter((p) => !p.bot && p.place !== 0);
    await Promise.all(due.map((p) => this.settleOne(m, p.id, p.place)));
  }

  private settleOne(m: MatchState, account: string, place: number): Promise<void> {
    return this.store.lock(`player:${account}`, async () => {
      const u = await this.store.getUser(account);
      const paid = paidMatches(u);
      if (u.lastMatch === m.id || paid.includes(m.id)) return;
      const delta = rankDelta(place);
      const rating = Math.max(0, num(u.rating, START_RATING) + delta);
      const bestPlace = num(u.bestPlace, 0) === 0 ? place : Math.min(num(u.bestPlace, 0), place);
      const games = num(u.games, 0) + 1;
      const wins = num(u.wins, 0) + (place === 1 ? 1 : 0);
      const name = typeof u.name === "string" ? u.name : defaultName(account);
      const row = { account, name, rating, bestPlace, games, at: this.now() };
      let ladderId = typeof u.ladderId === "string" ? u.ladderId : "";
      if (ladderId) await this.store.update(LADDER, ladderId, row);
      else ladderId = await this.store.add(LADDER, row);
      const patch: Record<string, unknown> = {
        rating, bestPlace, games, wins, ladderId, lastMatch: m.id, lastResult: { place, delta, rating },
        settled: [...paid, m.id].slice(-SETTLED_KEPT),
      };
      // The match is over: it is no longer one to come back to after a refresh (see resume in server.ts).
      if (u.activeRoom === m.id) {
        patch.activeRoom = "";
        patch.activeAt = 0;
      }
      await this.store.setUser(account, patch);
    });
  }

  async lastResult(account: string, matchId: string): Promise<MatchResult | null> {
    const u = await this.store.getUser(account);
    if (u.lastMatch !== matchId) return null;
    return (u.lastResult as MatchResult | undefined) ?? null;
  }
}
