import { act, advance, forfeit, join, newMatch, RuleError, type Action, type MatchState } from "../game/rules/match";
import { MemoryStore } from "../game/rules/memoryStore";
import type { AdKind, ChestKind, ChestRoll } from "../game/rules/economy";
import type { FunnelStep } from "../game/rules/funnel";
import { AccountService, type Expedition, type ExpeditionRow, type LadderRow, type MatchResult, type Profile } from "../game/rules/service";

// What the screens ask of the server, in two flavours with one shape: the real Verse8 server (a room
// per match, accounts in global state), and offline practice where the same rules run in this
// browser against three bots.

// The run as it stands, and online the private room for its next stage.
export interface ExpeditionStart extends Expedition {
  roomId?: string;
}

export interface AccountsApi {
  readonly offline: boolean;
  profile(): Promise<Profile>;
  setName(name: string): Promise<Profile>;
  ladder(): Promise<LadderRow[]>;
  expeditionLadder(): Promise<ExpeditionRow[]>;
  result(matchId: string): Promise<MatchResult | null>;
  buy(id: string): Promise<Profile>;
  upgrade(id: string): Promise<Profile>;
  awaken(id: string): Promise<Profile>;
  setShardTarget(id: string): Promise<Profile>;
  openChest(kind: ChestKind, bundle: boolean): Promise<ChestOpened>;
  // Pays a rewarded ad watched to the end (online only).
  claimAd(kind: AdKind, ref: string | number, requestId: string): Promise<Profile>;
  claimMission(index: number): Promise<Profile>;
  claimAttendance(): Promise<ChestOpened>;
  mark(step: FunnelStep): Promise<void>;
  funnelStats(): Promise<FunnelDay[]>;
  startExpedition(): Promise<ExpeditionStart>;
}

export type FunnelDay = { day: number; counts: Partial<Record<FunnelStep, number>> };

export interface ChestOpened {
  profile: Profile;
  rolls: ChestRoll[];
}

export interface MatchClient {
  readonly me: string;
  readonly offline: boolean;
  // Server time now, for phase countdowns.
  now(): number;
  subscribe(fn: (m: MatchState) => void): () => void;
  // Applies at once on this screen; the server's answer then replaces it. Rejects with an error code.
  act(action: Action): Promise<void>;
  quit(): Promise<void>;
  close(): void;
}

const CALL_TIMEOUT_MS = 15_000;

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server")), CALL_TIMEOUT_MS);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

// The code inside a server error ("Error: noGold" or a plain message).
export function errorCode(e: unknown): string {
  if (e instanceof RuleError) return e.code;
  const text = String((e as Error)?.message ?? e);
  const match = /([a-zA-Z]+)\s*$/.exec(text);
  return match ? match[1] : text;
}

export interface RemoteServer {
  remoteFunction(name: string, args?: unknown[], options?: { needResponse?: boolean }): Promise<unknown>;
  subscribeRoomState(roomId: string, cb: (state: unknown) => void): () => void;
}

// ---------------------------------------------------------------- online

export class OnlineAccounts implements AccountsApi {
  readonly offline = false;
  constructor(private readonly server: RemoteServer) {}
  private call<T>(name: string, args: unknown[] = []): Promise<T> {
    return withTimeout(this.server.remoteFunction(name, args) as Promise<T>);
  }
  profile() {
    return this.call<Profile>("profile");
  }
  setName(name: string) {
    return this.call<Profile>("setName", [name]);
  }
  ladder() {
    return this.call<LadderRow[]>("ladder");
  }
  expeditionLadder() {
    return this.call<ExpeditionRow[]>("expeditionLadder");
  }
  result(matchId: string) {
    return this.call<MatchResult | null>("result", [matchId]);
  }
  buy(id: string) {
    return this.call<Profile>("buy", [id]);
  }
  upgrade(id: string) {
    return this.call<Profile>("upgrade", [id]);
  }
  awaken(id: string) {
    return this.call<Profile>("awaken", [id]);
  }
  setShardTarget(id: string) {
    return this.call<Profile>("setShardTarget", [id]);
  }
  openChest(kind: ChestKind, bundle: boolean) {
    return this.call<ChestOpened>("openChest", [kind, bundle]);
  }
  claimAd(kind: AdKind, ref: string | number, requestId: string) {
    return this.call<Profile>("claimAd", [kind, ref, requestId]);
  }
  claimMission(index: number) {
    return this.call<Profile>("claimMission", [index]);
  }
  claimAttendance() {
    return this.call<ChestOpened>("claimAttendance");
  }
  mark(step: FunnelStep) {
    return this.call<void>("mark", [step]);
  }
  funnelStats() {
    return this.call<FunnelDay[]>("funnelStats");
  }
  startExpedition() {
    return this.call<ExpeditionStart>("startExpedition");
  }
}

export class OnlineMatch implements MatchClient {
  readonly offline = false;
  private listeners = new Set<(m: MatchState) => void>();
  private latest: MatchState | null = null;
  private offset = 0;
  private unsubscribe: (() => void) | null = null;
  private serverVersion = 0;
  private lastHeard = Date.now();
  private poll = 0;

  private constructor(
    private readonly server: RemoteServer,
    private readonly leaveRoom: () => void,
    readonly me: string,
  ) {}

  // Finds a lobby (or goes back to `resumeRoom`), joins its room and takes a seat. Throws "full" if the
  // seat was taken meanwhile, "over" if the match to resume has ended or was given up.
  static async connect(server: RemoteServer, joinRoom: (roomId: string) => Promise<void>, leaveRoom: () => void, me: string, resumeRoom?: string): Promise<OnlineMatch> {
    const call = <T,>(name: string, args: unknown[] = []) => withTimeout(server.remoteFunction(name, args) as Promise<T>);
    for (let attempt = 0; attempt < (resumeRoom ? 1 : 3); attempt++) {
      const { roomId } = resumeRoom ? { roomId: resumeRoom } : await call<{ roomId: string }>("findMatch");
      await joinRoom(roomId);
      const answer = await call<{ ok: boolean; match?: MatchState }>("arrive");
      if (!answer.ok || !answer.match) {
        leaveRoom();
        if (resumeRoom) throw new Error("over");
        continue;
      }
      const client = new OnlineMatch(server, leaveRoom, me);
      const sent = Date.now();
      const serverNow = await call<number>("clock").catch(() => Date.now());
      client.offset = serverNow - (sent + Date.now()) / 2;
      client.receive(answer.match);
      client.unsubscribe = server.subscribeRoomState(roomId, (state) => {
        const raw = (state as { match?: unknown })?.match;
        if (typeof raw === "string") client.receive(JSON.parse(raw) as MatchState);
      });
      client.startPolling();
      return client;
    }
    throw new Error("full");
  }

  // Room state updates can stop arriving (a dropped subscription, a reconnect). When nothing has come
  // for a while, or a phase should have ended, ask the server for the match directly.
  private startPolling(): void {
    this.poll = window.setInterval(() => {
      const quiet = Date.now() - this.lastHeard;
      const overdue = this.latest !== null && this.latest.phase !== "over" && this.now() > this.latest.endsAt + 1500;
      if (quiet < 4000 && !(overdue && quiet > 1500)) return;
      this.lastHeard = Date.now();
      withTimeout(this.server.remoteFunction("peek") as Promise<MatchState | null>).then(
        (m) => {
          if (m) this.receive(m);
        },
        () => undefined,
      );
    }, 1000);
  }

  private receive(m: MatchState): void {
    // An older copy (a late subscription event after a newer reply) never replaces a newer one.
    if (m.rev !== undefined && this.latest?.rev !== undefined && m.rev < this.latest.rev && m.id === this.latest.id) return;
    this.lastHeard = Date.now();
    this.serverVersion++;
    this.latest = m;
    for (const fn of this.listeners) fn(m);
  }

  now(): number {
    return Date.now() + this.offset;
  }

  subscribe(fn: (m: MatchState) => void): () => void {
    this.listeners.add(fn);
    if (this.latest) fn(this.latest);
    return () => this.listeners.delete(fn);
  }

  async act(action: Action): Promise<void> {
    const base = this.latest;
    if (base) {
      // Shown at once from the same rules; the server's copy follows and wins.
      const copy = JSON.parse(JSON.stringify(base)) as MatchState;
      act(copy, this.me, action);
      const version = this.serverVersion;
      this.latest = copy;
      for (const fn of this.listeners) fn(copy);
      try {
        const m = await withTimeout(this.server.remoteFunction("act", [action]) as Promise<MatchState>);
        if (this.serverVersion === version) this.receive(m);
      } catch (e) {
        // Put back what the server has.
        this.receive(base);
        throw new Error(errorCode(e));
      }
      return;
    }
    await withTimeout(this.server.remoteFunction("act", [action]));
  }

  async quit(): Promise<void> {
    await withTimeout(this.server.remoteFunction("quit")).catch(() => undefined);
    this.close();
  }

  close(): void {
    window.clearInterval(this.poll);
    this.unsubscribe?.();
    this.unsubscribe = null;
    // The SDK counts room subscriptions and can leave a count below zero after a reconnect; the next
    // subscription to that room would then never be made (seen in Grove Hunters).
    const counts = (this.server as { rsSubscribeCount?: Record<string, number> }).rsSubscribeCount;
    if (counts) for (const key of Object.keys(counts)) if (counts[key] < 0) delete counts[key];
    this.listeners.clear();
    this.leaveRoom();
  }
}

// ---------------------------------------------------------------- offline

const SAVE_KEY = "abc-offline-accounts";
const ME = "offline-player";

// Offline accounts and their rows (ranking, expedition ranking) kept in this browser.
class SavedStore extends MemoryStore {
  constructor() {
    super();
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { users: MemoryStore["users"]; collections?: MemoryStore["collections"] };
        this.users = saved.users ?? {};
        this.collections = saved.collections ?? {};
      }
    } catch {
      // A blocked or spoiled save just starts over.
    }
  }
  private save(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ users: this.users, collections: this.collections }));
    } catch {
      // Offline progress is not worth failing over.
    }
  }
  override async setUser(account: string, patch: Record<string, unknown>): Promise<void> {
    await super.setUser(account, patch);
    this.save();
  }
  override async add(collection: string, row: Record<string, unknown>): Promise<string> {
    const id = await super.add(collection, row);
    this.save();
    return id;
  }
  override async update(collection: string, id: string, row: Record<string, unknown>): Promise<void> {
    await super.update(collection, id, row);
    this.save();
  }
}

const offlineStore = new SavedStore();
const offlineAccounts = new AccountService(offlineStore, () => Date.now());

// Offline (no Verse8): the same accounts in this browser. Practice pays nothing; an expedition stage
// runs here and is paid here, so the whole loop can be tried without the server.
export class OfflineAccounts implements AccountsApi {
  readonly offline = true;
  profile() {
    return offlineAccounts.profile(ME);
  }
  setName(name: string) {
    return offlineAccounts.setName(ME, name);
  }
  ladder() {
    return offlineAccounts.ladder(ME);
  }
  expeditionLadder() {
    return offlineAccounts.expeditionLadder(ME);
  }
  result(matchId: string) {
    return offlineAccounts.lastResult(ME, matchId);
  }
  buy(id: string) {
    return offlineAccounts.buy(ME, id);
  }
  upgrade(id: string) {
    return offlineAccounts.upgrade(ME, id);
  }
  awaken(id: string) {
    return offlineAccounts.awaken(ME, id);
  }
  setShardTarget(id: string) {
    return offlineAccounts.setShardTarget(ME, id);
  }
  // Offline the seed is this browser's: the chests here pay only this browser's save.
  openChest(kind: ChestKind, bundle: boolean) {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    return offlineAccounts.openChest(ME, kind, bundle, seed);
  }
  claimAd(): Promise<Profile> {
    return Promise.reject(new RuleError("offline"));
  }
  claimMission(index: number) {
    return offlineAccounts.claimMission(ME, index);
  }
  claimAttendance() {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    return offlineAccounts.claimAttendance(ME, seed);
  }
  mark(step: FunnelStep) {
    return offlineAccounts.mark(ME, step);
  }
  funnelStats() {
    return offlineAccounts.funnelStats(14);
  }
  startExpedition(): Promise<ExpeditionStart> {
    return offlineAccounts.startExpedition(ME);
  }
}

export interface LocalOptions {
  // An expedition stage instead of practice: paid out when it ends.
  expedition?: { stage: number };
  // The champions the player owns (practice: all of them).
  own?: string[];
  // Levels of the player's champions.
  levels?: Record<string, number>;
  // The tutorial match: a weak enemy, so the first match is won.
  easy?: boolean;
}

// Practice: the match runs here, against three bots, on the same clock rules as the server.
export class LocalMatch implements MatchClient {
  readonly offline = true;
  readonly me = ME;
  private readonly m: MatchState;
  private listeners = new Set<(m: MatchState) => void>();
  private timer: number;

  private readonly paid: boolean;

  constructor(name: string, options: LocalOptions = {}) {
    const seed = Math.floor(Math.random() * 4294967296);
    const stage = options.expedition?.stage ?? 0;
    this.m = stage > 0
      ? newMatch(`localx-${Date.now().toString(36)}`, seed, Date.now(), "expedition", stage)
      : newMatch(`local-${Date.now().toString(36)}`, seed, Date.now());
    this.paid = stage > 0;
    if (options.easy) this.m.easy = true;
    join(this.m, ME, name, options.own, options.levels);
    // No one else is coming: start right away.
    this.m.endsAt = Date.now();
    this.timer = window.setInterval(() => this.tick(), 250);
    this.tick();
  }

  private lastEmit = 0;

  private emit(): void {
    this.lastEmit = Date.now();
    const copy = JSON.parse(JSON.stringify(this.m)) as MatchState;
    for (const fn of this.listeners) fn(copy);
  }

  private paused = false;
  private lastTick = Date.now();

  // Holds the clock (the tutorial talks over the first shop).
  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  private tick(): void {
    const now = Date.now();
    if (this.paused && this.m.phase !== "lobby") {
      this.m.endsAt += now - this.lastTick;
      // The countdown on screen reads endsAt: keep showing it standing still.
      if (now - this.lastEmit > 900) this.emit();
    }
    this.lastTick = now;
    if (!this.paused && advance(this.m, now)) {
      this.settle();
      this.emit();
    }
  }

  // An expedition stage is paid once it ends (practice never is).
  private settle(): void {
    if (!this.paid || this.m.phase !== "over" || this.m.settled) return;
    this.m.settled = true;
    void offlineAccounts.settle(JSON.parse(JSON.stringify(this.m)) as MatchState);
  }

  now(): number {
    return Date.now();
  }

  subscribe(fn: (m: MatchState) => void): () => void {
    this.listeners.add(fn);
    fn(JSON.parse(JSON.stringify(this.m)) as MatchState);
    return () => this.listeners.delete(fn);
  }

  async act(action: Action): Promise<void> {
    act(this.m, ME, action);
    advance(this.m, Date.now());
    this.settle();
    this.emit();
  }

  async quit(): Promise<void> {
    forfeit(this.m, ME);
    advance(this.m, Date.now());
    this.settle();
    this.emit();
    this.close();
  }

  close(): void {
    window.clearInterval(this.timer);
    this.listeners.clear();
  }
}
