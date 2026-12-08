import { adVerdict } from "../../src/game/rules/economy";
import type { FunnelStep } from "../../src/game/rules/funnel";
import { act, advance, forfeit, humans, join, leave, newMatch, player, rejoin, REJOIN_MS, type Action, type Ghost, type MatchState } from "../../src/game/rules/match";
import { AccountService, ghostOf, levelsOf, ownedOf, profileOf, RECORDS, starsOf, type Row, type Store } from "../../src/game/rules/service";

// The Verse8 game server. Rules live in src/game/rules (match.ts for a match, service.ts for accounts);
// this file only wires them to Verse8: global stores for accounts, room state for a match, the room
// tick for its clock. The account always comes from $sender or the hook, never from an argument.

const store: Store = {
  getUser: (account) => $global.getUserState(account),
  setUser: async (account, patch) => {
    await $global.updateUserState(account, patch);
  },
  add: async (collection, row) => {
    const made = (await $global.addCollectionItem(collection, row)) as { __id: string };
    return made.__id;
  },
  update: async (collection, id, row) => {
    await $global.updateCollectionItem(collection, { __id: id, ...row });
  },
  get: async (collection, id) => {
    // Reading a row that is not there throws.
    const row = await $global.getCollectionItem(collection, id).catch(() => null);
    return (row as Row | null) ?? null;
  },
  findBy: async (collection, field, value, limit) => {
    const rows = await $global.getCollectionItems(collection, { filters: [{ field, operator: "==", value }], limit });
    return rows as Row[];
  },
  topBy: async (collection, field, limit) => {
    const rows = await $global.getCollectionItems(collection, { orderBy: [{ field, direction: "desc" }], limit });
    return rows as Row[];
  },
  lock: (key, fn) => $lock(key, fn),
};

// Asks Verse8's ad verifier whether a rewarded ad was watched to the end (docs: ads/server-verification).
// The sandbox may have no fetch: then null, and the daily limits alone bound what an ad pays.
const AD_VERIFIER = "https://ads-verifier.verse8.io/ads/status?requestId=";
type Fetch = (url: string) => Promise<{ status: number; json(): Promise<unknown> }>;

// A wait between tries, where the sandbox has a timer (none: the tries run back to back).
function pause(ms: number): Promise<void> {
  const timer = (globalThis as { setTimeout?: (fn: () => void, ms: number) => unknown }).setTimeout;
  return typeof timer === "function" ? new Promise((resolve) => timer(resolve, ms)) : Promise.resolve();
}

async function verifyAd(requestId: string): Promise<boolean | null> {
  const fetcher = (globalThis as { fetch?: Fetch }).fetch;
  if (typeof fetcher !== "function") return null;
  try {
    for (let tries = 0; tries < 3; tries++) {
      if (tries > 0) await pause(1000);
      const res = await fetcher(`${AD_VERIFIER}${encodeURIComponent(requestId)}`);
      const body = (await res.json().catch(() => null)) as { status?: unknown } | null;
      const verdict = adVerdict(res.status, body?.status);
      if (verdict !== "pending") return verdict;
    }
    return null;
  } catch {
    return null;
  }
}

const accounts = new AccountService(store, () => Date.now(), verifyAd);

// A lobby takes new players for this long after it opens (a little less than its own countdown).
const LOBBY_OPEN_MS = 18_000;
// A match a player may still return to after a refresh is remembered on their account this long.
const RESUME_MS = 15 * 60_000;

function randomSeed(): number {
  return Math.floor(Math.random() * 4294967296);
}

// Expedition rooms are private: their ids start with this, and only the account that started the
// stage (its user state names the room) may take the seat.
const EXPEDITION_ROOM = "x";

// Recorded coaches for a new ranked match: those with a rating near this one first, then the latest.
// A few more than the empty seats, since a coach never meets their own record.
async function pickRecords(rating: number): Promise<Ghost[]> {
  const near = (await $global
    .getCollectionItems(RECORDS, { filters: [{ field: "rating", operator: ">=", value: rating - 200 }, { field: "rating", operator: "<=", value: rating + 200 }], limit: 12 })
    .catch(() => [])) as Row[];
  const latest = near.length >= 6 ? [] : ((await $global.getCollectionItems(RECORDS, { orderBy: [{ field: "at", direction: "desc" }], limit: 12 }).catch(() => [])) as Row[]);
  const seen = new Set<string>();
  const out: Ghost[] = [];
  for (const row of [...shuffled(near), ...latest]) {
    if (seen.has(row.__id)) continue;
    seen.add(row.__id);
    const g = ghostOf(row);
    if (g) out.push(g);
    if (out.length >= 6) break;
  }
  return out;
}

function shuffled<T>(list: T[]): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}

// The match is kept as one JSON string in room state, so an update replaces it whole.
async function loadMatch(roomId: string): Promise<MatchState | null> {
  const state = (await $room.getRoomState(["match"])) as { roomId?: string; match?: string };
  if (state.roomId && state.roomId !== roomId) return null;
  return typeof state.match === "string" ? (JSON.parse(state.match) as MatchState) : null;
}

async function saveMatch(m: MatchState): Promise<void> {
  m.rev = (m.rev ?? 0) + 1;
  await $room.updateRoomState({ match: JSON.stringify(m) }, { returnState: false } as never);
}

// A copy of a running match for when its room empties (everyone refreshed or closed the tab): Verse8
// deletes an empty room's state and stops ticking it. One row per room, with the room id as the row's
// id, so it is read, replaced and removed without a query. `due` says when the match is decided if
// nobody comes back (0 while a coach is in the room). The row is removed when the match ends, so a
// finished match cannot come back.
const SAVED = "savedMatches";

// When a match with no coach in the room is decided: once the last coach still expected back has
// been away too long. 0 while a coach is present, because then the room's own clock runs the match.
function decidedAt(m: MatchState): number {
  const coaches = humans(m).filter((p) => !p.surrendered);
  if (coaches.some((p) => !p.gone)) return 0;
  let last = 1;
  for (const p of coaches) last = Math.max(last, p.leftAt + REJOIN_MS);
  return last;
}

async function keepCopy(m: MatchState): Promise<void> {
  m.saved = true;
  // Adding under an id that exists replaces that row.
  await $global.addCollectionItem(SAVED, { match: JSON.stringify(m), at: Date.now(), due: decidedAt(m) }, { id: m.id });
}

async function savedRow(roomId: string): Promise<{ match: string; due: number } | null> {
  // Reading a row that is not there throws.
  const row = (await $global.getCollectionItem(SAVED, roomId).catch(() => null)) as { match?: unknown; due?: unknown } | null;
  if (typeof row?.match !== "string") return null;
  return { match: row.match, due: typeof row.due === "number" ? row.due : 0 };
}

async function savedCopy(roomId: string): Promise<MatchState | null> {
  const row = await savedRow(roomId);
  if (!row) return null;
  const m = JSON.parse(row.match) as MatchState;
  return m.phase === "over" ? null : m;
}

// Whether a copy is not to be closed yet: there is none, a coach is in its room, or its time has not
// come (which a coach giving it up does not wait for).
function notYet(row: { due: number } | null, now: number, giveUp: string): boolean {
  return !row || row.due <= 0 || (!giveUp && row.due > now);
}

// Ends a match everyone walked out of, on its copy and without its room (which Verse8 has deleted):
// the coaches away too long have surrendered, so the match is over and the losses are paid. Before
// that moment it only acts for `giveUp`, a coach who has gone on to another match and so surrenders
// this one now. Answers whether the match was paid out.
async function closeAbandoned(roomId: string, now: number, giveUp = ""): Promise<boolean> {
  // Looked at first without the lock: nearly always there is nothing to close.
  if (notYet(await savedRow(roomId), now, giveUp)) return false;
  return roomLock(roomId, async () => {
    const row = await savedRow(roomId);
    if (!row || notYet(row, now, giveUp)) return false;
    const m = JSON.parse(row.match) as MatchState;
    if (giveUp) forfeit(m, giveUp);
    advance(m, now);
    if (m.phase !== "over") {
      await keepCopy(m);
      return false;
    }
    await accounts.settle(m);
    await $global.deleteCollectionItem(SAVED, roomId).catch(() => undefined);
    return true;
  });
}

// Closes the walked-out-of matches whose time has come, a few at a time.
async function sweepAbandoned(now: number): Promise<void> {
  const filters = [{ field: "due", operator: ">" as const, value: 0 }, { field: "due", operator: "<=" as const, value: now }];
  const rows = (await $global.getCollectionItems(SAVED, { filters, limit: 5 }).catch(() => [])) as Row[];
  for (const row of rows) await closeAbandoned(row.__id, now).catch(() => false);
}

async function dropCopy(m: MatchState): Promise<void> {
  if (!m.saved) return;
  await $global.deleteCollectionItem(SAVED, m.id).catch(() => undefined);
  m.saved = false;
}

function roomLock<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
  return $lock(`room:${roomId}`, fn);
}

async function settleIfOver(m: MatchState): Promise<void> {
  if (m.phase !== "over" || m.settled) return;
  await accounts.settle(m);
  m.settled = true;
  await dropCopy(m);
}

// Whether the clock has anything to do for this match right now. advance() leaves a match it does not
// change untouched, so a match that answers false here is still exactly as it was read.
function due(m: MatchState, now: number): boolean {
  return m.phase === "over" ? !m.settled : advance(m, now);
}

// Moves the room's match on if its time has come, and answers it. Ticks and peeks find nothing to do
// nearly every time (a tick comes five times a second), so the match is first read without the room
// lock; only when something is due is it read again under the lock, moved on and saved.
async function step(roomId: string): Promise<MatchState | null> {
  const seen = await loadMatch(roomId);
  if (!seen) return null;
  if (!due(seen, Date.now())) return seen;
  return roomLock(roomId, async () => {
    const m = await loadMatch(roomId);
    if (!m) return null;
    const changed = advance(m, Date.now());
    const wasSettled = m.settled;
    await settleIfOver(m);
    if (changed || m.settled !== wasSettled) await saveMatch(m);
    return m;
  });
}

export class Server {
  static $roomTickIdleMs = 1000;

  // ---------------------------------------------------------- accounts

  // Also where a coach who closed the tab on a match meets its result: opening the game again reads
  // the profile first, and a match they walked out of for too long is ended and paid before it answers.
  async profile() {
    const account = $sender.account;
    const u = await $global.getUserState(account);
    const room = typeof u.activeRoom === "string" ? u.activeRoom : "";
    if (room && (await closeAbandoned(room, Date.now()).catch(() => false))) return accounts.profile(account);
    const record = typeof u.recordRow === "string" ? await store.get(RECORDS, u.recordRow) : null;
    return profileOf(account, u, record, Date.now());
  }

  buy(id: unknown) {
    return accounts.buy($sender.account, id);
  }

  upgrade(id: unknown) {
    return accounts.upgrade($sender.account, id);
  }

  awaken(id: unknown) {
    return accounts.awaken($sender.account, id);
  }

  setShardTarget(id: unknown) {
    return accounts.setShardTarget($sender.account, id);
  }

  // The chest's seed is the server's, never the caller's.
  openChest(kind: unknown, bundle: unknown) {
    return accounts.openChest($sender.account, kind, bundle, randomSeed());
  }

  claimAd(kind: unknown, ref: unknown, requestId: unknown) {
    return accounts.claimAd($sender.account, kind, ref, requestId);
  }

  claimMission(index: unknown) {
    return accounts.claimMission($sender.account, index);
  }

  // A chest day's seed is the server's, never the caller's.
  claimAttendance() {
    return accounts.claimAttendance($sender.account, randomSeed());
  }

  // A first-time step of the caller's path (funnel.ts ignores unknown steps). Counted once per account.
  mark(step: unknown) {
    return accounts.mark($sender.account, String(step) as FunnelStep);
  }

  // Per-day tallies of those steps, for the builder's ?funnel view. Counts only, no accounts.
  funnelStats() {
    return accounts.funnelStats(14);
  }

  // VX Shop calls this when a purchase is paid (the account is the buyer's, from the platform).
  async $onItemPurchased(purchase: { account: string; purchaseId: string; productId: string; quantity?: number; metadata?: unknown }) {
    await accounts.grantPurchase(purchase.account, purchase.productId, purchase.purchaseId, purchase.quantity);
    return { success: true };
  }

  async expeditionLadder() {
    await sweepAbandoned(Date.now());
    return accounts.expeditionLadder($sender.account);
  }

  // Starts (or carries on) the expedition run and answers a fresh private room for its next stage.
  async startExpedition() {
    const account = $sender.account;
    const run = await accounts.startExpedition(account);
    const roomId = `${EXPEDITION_ROOM}${Date.now().toString(36)}${randomSeed().toString(36)}`;
    await store.setUser(account, { expRoom: roomId });
    return { roomId, ...run };
  }

  setName(name: unknown) {
    return accounts.setName($sender.account, name);
  }

  // The ranking counts every match that is decided, also those nobody came back to.
  async ladder() {
    await sweepAbandoned(Date.now());
    return accounts.ladder($sender.account);
  }

  result(matchId: unknown) {
    return accounts.lastResult($sender.account, String(matchId));
  }

  // ---------------------------------------------------------- matchmaking

  // Answers the room to join: the open lobby while it is young and not full, else a new one.
  async findMatch() {
    const now = Date.now();
    return $lock("matchmaking", async () => {
      const g = (await $global.getGlobalState()) as { lobby?: { roomId?: unknown; openUntil?: unknown; seats?: unknown } };
      const open = g.lobby;
      // The open lobby keeps its own count of people sent to it; Verse8's room head count was not
      // reliable for this on the live server (two players a few seconds apart got different rooms).
      const seats = typeof open?.seats === "number" ? open.seats : 0;
      if (open && typeof open.roomId === "string" && typeof open.openUntil === "number" && open.openUntil > now && seats < 4) {
        await $global.updateGlobalState({ lobby: { roomId: open.roomId, openUntil: open.openUntil, seats: seats + 1 } });
        return { roomId: open.roomId };
      }
      const roomId = `m${now.toString(36)}${randomSeed().toString(36)}`;
      await $global.updateGlobalState({ lobby: { roomId, openUntil: now + LOBBY_OPEN_MS, seats: 1 } });
      return { roomId };
    });
  }

  // Called once the client has joined the room: takes a seat in its lobby (or finds the seat it had).
  async arrive() {
    const roomId = $sender.roomId;
    const account = $sender.account;
    if (!roomId) throw new Error("notInMatch");
    const u = await $global.getUserState(account);
    const name = profileOf(account, u, null, Date.now()).name;
    // Arriving somewhere else gives up a match this coach walked out of.
    const before = typeof u.activeRoom === "string" ? u.activeRoom : "";
    if (before && before !== roomId) await closeAbandoned(before, Date.now(), account).catch(() => false);
    const expedition = roomId.startsWith(EXPEDITION_ROOM);
    return roomLock(roomId, async () => {
      const now = Date.now();
      let m = (await loadMatch(roomId)) ?? (await savedCopy(roomId));
      if (!m) {
        if (expedition) {
          // Only the account that started this stage, and only while its run is under way.
          const stage = typeof u.expStage === "number" ? u.expStage : 0;
          if (u.expRoom !== roomId || stage < 1) return { ok: false as const, reason: "over" };
          m = newMatch(roomId, randomSeed(), now, "expedition", stage);
        } else {
          m = newMatch(roomId, randomSeed(), now);
          m.ghosts = await pickRecords(profileOf(account, u, null, Date.now()).rating);
        }
      }
      if (!join(m, account, name, ownedOf(u), levelsOf(u), starsOf(u))) return { ok: false as const, reason: "full" };
      const me = player(m, account);
      // Time away is counted first, so someone back after the 20 seconds has already surrendered.
      if (me && m.phase !== "lobby") {
        advance(m, now);
        if (!rejoin(m, account)) {
          // Away too long: the surrender (and the match end, if nobody else is left) is paid out now.
          await settleIfOver(m);
          await saveMatch(m);
          // Nothing here to come back to any more.
          await store.setUser(account, { activeRoom: "", activeAt: 0 });
          return { ok: false as const, reason: "over" };
        }
      }
      advance(m, now);
      // A coach is in the room again: the copy is no longer waiting to be decided without it.
      if (m.saved && m.phase !== "over") await keepCopy(m).catch(() => undefined);
      await saveMatch(m);
      await store.setUser(account, { activeRoom: roomId, activeAt: now });
      return { ok: true as const, match: m };
    });
  }

  async act(action: unknown) {
    const roomId = $sender.roomId;
    const account = $sender.account;
    if (!roomId) throw new Error("notInMatch");
    return roomLock(roomId, async () => {
      const m = await loadMatch(roomId);
      if (!m) throw new Error("notInMatch");
      act(m, account, action as Action);
      advance(m, Date.now());
      await settleIfOver(m);
      await saveMatch(m);
      return m;
    });
  }

  // The room of a match this player was in and may return to (after a refresh), or null.
  async resume() {
    const u = (await $global.getUserState($sender.account)) as { activeRoom?: unknown; activeAt?: unknown };
    const roomId = typeof u.activeRoom === "string" ? u.activeRoom : "";
    const at = typeof u.activeAt === "number" ? u.activeAt : 0;
    if (!roomId || Date.now() - at > RESUME_MS) return null;
    return { roomId };
  }

  async quit() {
    const roomId = $sender.roomId;
    const account = $sender.account;
    if (!roomId) return null;
    return roomLock(roomId, async () => {
      const m = await loadMatch(roomId);
      if (!m) return null;
      forfeit(m, account);
      // With no coach left the match ends right here and is paid; otherwise bots carry on.
      advance(m, Date.now());
      await store.setUser(account, { activeRoom: "", activeAt: 0 });
      await settleIfOver(m);
      await saveMatch(m);
      return m;
    });
  }

  // The match as it stands, moved on if its time has come. Clients ask for it when room state updates
  // stop arriving (a dropped subscription would otherwise leave them watching a lobby that already began).
  async peek() {
    const roomId = $sender.roomId;
    if (!roomId) return null;
    return step(roomId);
  }

  // Server time, so clients can count down to phase ends.
  clock() {
    return Date.now();
  }

  // ---------------------------------------------------------- room lifecycle

  async onRoomLeave(roomId: string, account: string) {
    await roomLock(roomId, async () => {
      const m = await loadMatch(roomId);
      if (!m) return;
      leave(m, account, Date.now());
      // An emptied room loses its state; keep a copy so a coach who refreshed can come back to it.
      if (m.phase !== "lobby" && m.phase !== "over") await keepCopy(m).catch(() => undefined);
      await saveMatch(m);
    });
  }

  async $roomTick(_delta: number, roomId: string) {
    await step(roomId);
  }
}
