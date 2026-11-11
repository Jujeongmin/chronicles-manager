import { act, advance, forfeit, join, leave, newMatch, player, rejoin, type Action, type MatchState } from "../../src/game/rules/match";
import { AccountService, type Row, type Store } from "../../src/game/rules/service";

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

const accounts = new AccountService(store, () => Date.now());

// A lobby takes new players for this long after it opens (a little less than its own countdown).
const LOBBY_OPEN_MS = 18_000;
// A match a player may still return to after a refresh is remembered on their account this long.
const RESUME_MS = 15 * 60_000;

function randomSeed(): number {
  return Math.floor(Math.random() * 4294967296);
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

// A copy of a running match for when its room empties (everyone refreshed): Verse8 deletes an empty
// room's state. One row per room, with the room id as the row's id, so it is read, replaced and
// removed without a query. It is removed when the match ends, so a finished match cannot come back.
const SAVED = "savedMatches";

async function keepCopy(m: MatchState): Promise<void> {
  m.saved = true;
  // Adding under an id that exists replaces that row.
  await $global.addCollectionItem(SAVED, { match: JSON.stringify(m), at: Date.now() }, { id: m.id });
}

async function savedCopy(roomId: string): Promise<MatchState | null> {
  // Reading a row that is not there throws.
  const row = (await $global.getCollectionItem(SAVED, roomId).catch(() => null)) as { match?: unknown } | null;
  if (typeof row?.match !== "string") return null;
  const m = JSON.parse(row.match) as MatchState;
  return m.phase === "over" ? null : m;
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

  profile() {
    return accounts.profile($sender.account);
  }

  setName(name: unknown) {
    return accounts.setName($sender.account, name);
  }

  ladder() {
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
    const name = await accounts.name(account);
    return roomLock(roomId, async () => {
      const now = Date.now();
      const m = (await loadMatch(roomId)) ?? (await savedCopy(roomId)) ?? newMatch(roomId, randomSeed(), now);
      if (!join(m, account, name)) return { ok: false as const, reason: "full" };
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
