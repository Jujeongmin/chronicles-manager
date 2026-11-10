import { BOARD_SLOTS, simulate, type Piece, type Team } from "./battle";
import { BOT_NAMES, botTeam } from "./bots";
import { Rng, hash, hashText } from "./rng";
import { MAX_ACTIONS, RuleError, applyAction, boardCap, boardCount, isFinished, newRun, nextRound, ratingDelta, type Action, type RunState } from "./run";
import { unitDef } from "./units";

// Everything the game server decides, against a small storage interface: server/src/server.ts backs it
// with Verse8's stores, the offline mode with localStorage, and the tests with a map. Nothing a client
// reports is believed: actions are replayed through the rules and fights are computed here.

export const START_RATING = 1000;
export const LADDER_SHOWN = 50;
const SNAPSHOT_BUCKETS = 8;
const SNAPSHOT_READ = 40;
const SNAPSHOTS = "snapshots";
const LADDER = "ladder";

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
  rating: number;
  best: number;
  runs: number;
  run: RunState | null;
}

export interface RunEnd {
  wins: number;
  losses: number;
  delta: number;
  rating: number;
  best: number;
}

export interface FightReport {
  round: number;
  seed: number;
  mine: Team;
  theirs: Team;
  theirName: string;
  won: boolean;
  run: RunState | null;
  end: RunEnd | null;
}

export interface LadderRow {
  name: string;
  rating: number;
  best: number;
  mine: boolean;
}

const ADJECTIVES = ["붉은", "푸른", "검은", "은빛", "황금", "서리", "폭풍", "고요한", "거친", "빛나는", "잠든", "떠도는"];
const NOUNS = ["까마귀", "늑대", "발키리", "거인", "드워프", "뱀", "독수리", "방패", "도끼", "룬", "망령", "수사슴"];

// Names come from the account, so there is no player text to moderate and no account id on screen.
export function playerName(account: string): string {
  const h = hashText(account);
  return `${ADJECTIVES[h % ADJECTIVES.length]} ${NOUNS[(h >>> 8) % NOUNS.length]} ${1000 + ((h >>> 16) % 9000)}`;
}

function bucketKey(round: number, bucket: number): string {
  return `${round}:${bucket}`;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function cleanTeam(raw: unknown): Team | null {
  if (!Array.isArray(raw) || raw.length !== BOARD_SLOTS) return null;
  const team: Team = [];
  for (const entry of raw as unknown[]) {
    if (entry === null) {
      team.push(null);
      continue;
    }
    const p = entry as Partial<Piece>;
    if (typeof p?.id !== "string" || !unitDef(p.id) || typeof p.star !== "number") return null;
    team.push({ id: p.id, star: p.star });
  }
  return team;
}

export class GameService {
  constructor(
    private readonly store: Store,
    private readonly now: () => number,
    private readonly randomSeed: () => number,
  ) {}

  private withAccount<T>(account: string, fn: () => Promise<T>): Promise<T> {
    return this.store.lock(`player:${account}`, fn);
  }

  async profile(account: string): Promise<Profile> {
    const u = await this.store.getUser(account);
    return {
      name: playerName(account),
      rating: num(u.rating, START_RATING),
      best: num(u.best, 0),
      runs: num(u.runs, 0),
      run: (u.run as RunState | undefined) ?? null,
    };
  }

  async startRun(account: string): Promise<RunState> {
    return this.withAccount(account, async () => {
      const u = await this.store.getUser(account);
      if (u.run) return u.run as RunState;
      const seed = this.randomSeed() >>> 0;
      const run = newRun(`${this.now().toString(36)}-${seed.toString(36)}`, seed);
      await this.store.setUser(account, { run, last: null });
      return run;
    });
  }

  // The round's actions are replayed; then the fight. Sending the same round twice (a retry after a
  // lost answer) gets the same report rather than a second fight.
  async commitRound(account: string, runId: unknown, round: unknown, rawActions: unknown): Promise<FightReport> {
    return this.withAccount(account, async () => {
      const u = await this.store.getUser(account);
      const last = u.last as (FightReport & { runId: string }) | null | undefined;
      if (last && last.runId === runId && last.round === round) return last;
      const start = u.run as RunState | undefined;
      if (!start || start.id !== runId) throw new RuleError("진행 중인 원정이 아닙니다");
      if (start.round !== round) throw new RuleError("라운드가 맞지 않습니다");
      if (!Array.isArray(rawActions) || rawActions.length > MAX_ACTIONS) throw new RuleError("행동 목록이 잘못되었습니다");

      let state: RunState = start;
      for (const action of rawActions as Action[]) state = applyAction(state, action);
      if (boardCount(state.board) > boardCap(state.round)) throw new RuleError("출전 인원을 넘었습니다");

      const rating = num(u.rating, START_RATING);
      const snaps = { ...((u.snaps as Record<string, string> | undefined) ?? {}) };
      await this.saveSnapshot(account, state, rating, snaps);
      const foe = await this.findOpponent(account, state, rating);

      const seed = hash(state.seed, state.round * 7919);
      const won = simulate(state.board, foe.team, seed).winner === 0;
      const after = nextRound(state, won);
      const finished = isFinished(after);
      const end = finished ? await this.finish(account, u, after) : null;
      const report: FightReport = {
        round: state.round, seed, mine: state.board, theirs: foe.team, theirName: foe.name, won,
        run: finished ? null : after, end,
      };
      await this.store.setUser(account, { run: report.run, snaps, last: { ...report, runId: start.id } });
      return report;
    });
  }

  async abandon(account: string): Promise<RunEnd | null> {
    return this.withAccount(account, async () => {
      const u = await this.store.getUser(account);
      const run = u.run as RunState | undefined;
      if (!run) return null;
      const end = await this.finish(account, u, run);
      await this.store.setUser(account, { run: null });
      return end;
    });
  }

  async ladder(account: string): Promise<LadderRow[]> {
    const rows = await this.store.topBy(LADDER, "rating", LADDER_SHOWN);
    return rows.map((r) => ({ name: String(r.name), rating: num(r.rating, 0), best: num(r.best, 0), mine: r.account === account }));
  }

  private async finish(account: string, u: Record<string, unknown>, run: RunState): Promise<RunEnd> {
    const delta = ratingDelta(run.wins);
    const rating = Math.max(0, num(u.rating, START_RATING) + delta);
    const best = Math.max(num(u.best, 0), run.wins);
    const runs = num(u.runs, 0) + 1;
    const row = { account, name: playerName(account), rating, best, runs, at: this.now() };
    let ladderId = typeof u.ladderId === "string" ? u.ladderId : "";
    if (ladderId) await this.store.update(LADDER, ladderId, row);
    else ladderId = await this.store.add(LADDER, row);
    await this.store.setUser(account, { rating, best, runs, ladderId });
    return { wins: run.wins, losses: run.losses, delta, rating, best };
  }

  // One row per account and round, overwritten each run, so the collection cannot outgrow its players.
  private async saveSnapshot(account: string, state: RunState, rating: number, snaps: Record<string, string>): Promise<void> {
    if (boardCount(state.board) === 0) return;
    const bucket = new Rng(hash(state.seed, state.round)).int(SNAPSHOT_BUCKETS);
    const row = {
      key: bucketKey(state.round, bucket), account, name: playerName(account), team: state.board,
      round: state.round, wins: state.wins, rating, at: this.now(),
    };
    const known = snaps[state.round];
    if (known) await this.store.update(SNAPSHOTS, known, row);
    else snaps[state.round] = await this.store.add(SNAPSHOTS, row);
  }

  private async findOpponent(account: string, state: RunState, rating: number): Promise<{ team: Team; name: string }> {
    const rng = new Rng(hash(state.seed, state.round * 31));
    const first = rng.int(SNAPSHOT_BUCKETS);
    for (let i = 0; i < 3; i++) {
      const rows = await this.store.findBy(SNAPSHOTS, "key", bucketKey(state.round, (first + i) % SNAPSHOT_BUCKETS), SNAPSHOT_READ);
      let best: { team: Team; name: string } | null = null;
      let bestScore = Infinity;
      for (const row of rows) {
        if (row.account === account) continue;
        const team = cleanTeam(row.team);
        if (!team) continue;
        const score = Math.abs(num(row.wins, 0) - state.wins) * 150 + Math.abs(num(row.rating, START_RATING) - rating) + rng.int(120);
        if (score < bestScore) {
          bestScore = score;
          best = { team, name: String(row.name) };
        }
      }
      if (best) return best;
    }
    const seed = hash(state.seed, state.round * 104729);
    return { team: botTeam(state.round, seed), name: BOT_NAMES[seed % BOT_NAMES.length] };
  }
}
