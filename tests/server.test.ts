import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// server/src/server.ts against a small stand-in for Verse8's stores. Unlike the sandbox behind
// `npm --prefix server test`, this one deletes a room's state when its last user leaves (as the live
// platform does) and counts lock and storage calls.

type Doc = Record<string, unknown>;

const world = {
  account: "",
  room: "",
  rooms: {} as Record<string, Doc>,
  users: {} as Record<string, Doc>,
  global: {} as Doc,
  collections: {} as Record<string, Map<string, Doc>>,
  locks: [] as string[],
  roomReads: 0,
  nextId: 1,
};

const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const table = (name: string) => (world.collections[name] ??= new Map<string, Doc>());

const fakes = {
  $sender: {
    get account() {
      return world.account;
    },
    get roomId() {
      return world.room || undefined;
    },
  },
  $room: {
    getRoomState: async () => {
      world.roomReads++;
      return { ...copy(world.rooms[world.room] ?? {}), roomId: world.room };
    },
    updateRoomState: async (patch: Doc) => {
      world.rooms[world.room] = { ...(world.rooms[world.room] ?? {}), ...copy(patch) };
    },
  },
  $global: {
    getGlobalState: async () => copy(world.global),
    updateGlobalState: async (patch: Doc) => {
      world.global = { ...world.global, ...copy(patch) };
    },
    getUserState: async (account: string) => copy(world.users[account] ?? {}),
    updateUserState: async (account: string, patch: Doc) => {
      world.users[account] = { ...(world.users[account] ?? {}), ...copy(patch) };
    },
    addCollectionItem: async (name: string, item: Doc, options?: { id?: string }) => {
      const id = options?.id ?? `row${world.nextId++}`;
      table(name).set(id, { ...copy(item), __id: id });
      return { ...item, __id: id };
    },
    updateCollectionItem: async (name: string, item: Doc) => {
      const id = String(item.__id);
      table(name).set(id, { ...(table(name).get(id) ?? {}), ...copy(item) });
      return { __id: id };
    },
    getCollectionItem: async (name: string, id: string) => {
      const row = table(name).get(id);
      if (!row) throw new Error("not found");
      return copy(row);
    },
    deleteCollectionItem: async (name: string, id: string) => {
      table(name).delete(id);
      return { __id: id };
    },
    getCollectionItems: async (name: string, options: { filters?: { field: string; operator: string; value: unknown }[]; orderBy?: { field: string }[]; limit?: number }) => {
      let rows = [...table(name).values()];
      for (const f of options.filters ?? []) {
        rows = rows.filter((r) => {
          const value = r[f.field];
          if (f.operator === "==") return value === f.value;
          // A row without the field matches no range, as in the real store.
          if (typeof value !== "number" || typeof f.value !== "number") return false;
          if (f.operator === ">") return value > f.value;
          if (f.operator === ">=") return value >= f.value;
          if (f.operator === "<") return value < f.value;
          return f.operator === "<=" ? value <= f.value : false;
        });
      }
      for (const o of options.orderBy ?? []) rows.sort((a, b) => Number(b[o.field]) - Number(a[o.field]));
      return copy(rows.slice(0, options.limit ?? 100));
    },
  },
  $lock: async <T,>(key: string, fn: () => Promise<T>) => {
    world.locks.push(key);
    return fn();
  },
};

interface ServerApi {
  arrive(): Promise<{ ok: boolean; reason?: string; match?: { phase: string; rev: number; settled: boolean; mode?: string; stage?: number; players: { id: string; name: string; bot: boolean; rec?: { id: string }; own?: string[] }[] } }>;
  quit(): Promise<unknown>;
  peek(): Promise<{ phase: string; rev: number; settled: boolean } | null>;
  resume(): Promise<{ roomId: string } | null>;
  profile(): Promise<{ games: number; rating: number }>;
  ladder(): Promise<{ name: string; rating: number; games: number; mine: boolean }[]>;
  startExpedition(): Promise<{ roomId: string; stage: number; lives: number; best: number }>;
  buy(id: unknown): Promise<{ gold: number; owned: string[] }>;
  openChest(kind: unknown, bundle: unknown): Promise<{ profile: { gold: number; shards: Record<string, number> }; rolls: unknown[] }>;
  awaken(id: unknown): Promise<{ stars: Record<string, number> }>;
  setShardTarget(id: unknown): Promise<{ shardTarget: string }>;
  claimAd(kind: unknown, ref: unknown, requestId: unknown): Promise<{ gold: number }>;
  claimMission(index: unknown): Promise<{ gold: number }>;
  mark(step: unknown): Promise<void>;
  funnelStats(): Promise<{ day: number; counts: Record<string, number> }[]>;
  claimAttendance(): Promise<{ profile: { gold: number; attendance: { step: number; ready: boolean } }; rolls: unknown[] }>;
  $onItemPurchased(purchase: { account: string; purchaseId: string; productId: string; quantity: number; metadata?: unknown }): Promise<{ success: boolean }>;
  act(action: unknown): Promise<{ phase: string }>;
  onRoomLeave(roomId: string, account: string): Promise<void>;
  $roomTick(delta: number, roomId: string): Promise<void>;
}

let server: ServerApi;

beforeAll(async () => {
  Object.assign(globalThis, fakes);
  // By a computed path, so the client's type check does not follow into the server's globals.
  const path = new URL("../server/src/server.ts", import.meta.url).href;
  const mod = (await import(/* @vite-ignore */ path)) as { Server: new () => ServerApi };
  server = new mod.Server();
});

beforeEach(() => {
  Object.assign(world, { account: "", room: "", rooms: {}, users: {}, global: {}, collections: {}, locks: [], roomReads: 0 });
  // Only the clock is in the test's hands; promises and timers run as usual.
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

// A match under way with these coaches (bots in the other seats): the lobby's wait is cut short.
async function running(room: string, coaches: string[]): Promise<string[]> {
  const present = await seated(room, coaches);
  const m = JSON.parse(String(world.rooms[room].match)) as { endsAt: number };
  m.endsAt = Date.now() - 1;
  world.rooms[room].match = JSON.stringify(m);
  as(coaches[0], room);
  expect((await server.peek())?.phase).toBe("ban");
  return present;
}

const as = (account: string, room = "") => {
  world.account = account;
  world.room = room;
};

// A hook or tick runs for its room, with no calling player.
async function leave(room: string, account: string, present: string[]): Promise<void> {
  as("$system", room);
  await server.onRoomLeave(room, account);
  present.splice(present.indexOf(account), 1);
  if (present.length === 0) delete world.rooms[room];
}

async function tick(room: string): Promise<void> {
  as("$system", room);
  await server.$roomTick(200, room);
}

async function seated(room: string, coaches: string[]): Promise<string[]> {
  for (const account of coaches) {
    as(account, room);
    expect((await server.arrive()).ok).toBe(true);
  }
  return [...coaches];
}

describe("the server", () => {
  it("a tick with nothing to do takes no lock and writes nothing", async () => {
    await seated("quiet", ["a", "b", "c", "d"]);
    as("a", "quiet");
    const before = await server.peek();
    world.locks = [];
    world.roomReads = 0;
    for (let i = 0; i < 10; i++) await tick("quiet");
    expect(world.locks).toEqual([]);
    expect(world.roomReads).toBe(10);
    as("a", "quiet");
    expect((await server.peek())?.rev).toBe(before?.rev);
    expect(world.locks).toEqual([]);
  });

  it("a match that ended is not brought back from its copy once the room has emptied", async () => {
    const coaches = ["a", "b", "c", "d"];
    const present = await seated("done", coaches);
    // One coach refreshes mid-match: a copy is kept; they come back.
    await leave("done", "b", present);
    expect(world.collections.savedMatches?.has("done")).toBe(true);
    present.push("b");
    as("b", "done");
    expect((await server.arrive()).match?.phase).toBe("ban");
    // All give up; the tick ends the match, pays it and removes the copy.
    for (const account of coaches) {
      as(account, "done");
      await server.quit();
    }
    await tick("done");
    as("a", "done");
    const over = await server.peek();
    expect(over?.phase).toBe("over");
    expect(over?.settled).toBe(true);
    expect(world.collections.savedMatches?.has("done")).toBe(false);
    // Everyone leaves; Verse8 deletes the empty room's state.
    for (const account of coaches) await leave("done", account, present);
    expect(world.rooms.done).toBeUndefined();
    expect(world.collections.savedMatches?.has("done")).toBe(false);
    for (const account of coaches) {
      as(account);
      expect(await server.resume()).toBe(null);
    }
    // Walking back into that room finds no running match.
    as("b", "done");
    const again = await server.arrive();
    expect(again.ok && again.match?.phase !== "lobby").toBe(false);
    as("b");
    expect(await server.profile()).toMatchObject({ games: 1, rating: 980 });
  });

  it("a match everyone refreshed out of is still there to come back to", async () => {
    const present = await running("back", ["a", "b"]);
    await leave("back", "a", present);
    await leave("back", "b", present);
    expect(world.rooms.back).toBeUndefined();
    as("a");
    expect(await server.resume()).toEqual({ roomId: "back" });
    as("a", "back");
    const again = await server.arrive();
    expect(again.ok).toBe(true);
    expect(again.match?.phase).toBe("ban");
  });

  // Verse8 deletes a room when its last user leaves and no longer ticks it. The match must still end.
  describe("a match everyone walked out of", () => {
    it("closing the tab on a match against bots costs the loss, once the 20 seconds are up", async () => {
      const present = await running("solo", ["a"]);
      await leave("solo", "a", present);
      expect(world.rooms.solo).toBeUndefined();
      // Opening the game again in time changes nothing yet.
      later(5_000);
      as("a");
      expect(await server.profile()).toMatchObject({ games: 0, rating: 1000 });
      expect(await server.resume()).toEqual({ roomId: "solo" });
      // Too late: the match has ended without its room and the loss is on the profile.
      later(16_000);
      expect(await server.profile()).toMatchObject({ games: 1, rating: 980 });
      expect(await server.resume()).toBe(null);
      expect(world.collections.savedMatches?.has("solo")).toBe(false);
      // Asking again does not pay again.
      expect(await server.profile()).toMatchObject({ games: 1, rating: 980 });
    });

    it("is counted in the ranking even if the coach never opens the game again", async () => {
      const present = await running("gone", ["a", "b"]);
      await leave("gone", "a", present);
      await leave("gone", "b", present);
      later(21_000);
      as("visitor");
      const rows = await server.ladder();
      expect(rows.map((r) => r.rating)).toEqual([980, 980]);
      expect(world.users.a).toMatchObject({ games: 1, rating: 980 });
      expect(world.users.b).toMatchObject({ games: 1, rating: 980 });
      expect(world.collections.savedMatches?.has("gone")).toBe(false);
    });

    it("coming back within the 20 seconds keeps the seat, and nothing is paid behind the coach's back", async () => {
      const present = await running("intime", ["a"]);
      await leave("intime", "a", present);
      later(10_000);
      as("a", "intime");
      const back = await server.arrive();
      expect(back.ok).toBe(true);
      expect(back.match?.phase).not.toBe("over");
      // Long after the old deadline the ranking sweep leaves the match alone: its room is alive again.
      later(60_000);
      as("visitor");
      expect(await server.ladder()).toEqual([]);
      expect(world.users.a.games).toBeUndefined();
    });

    it("going on to another match gives up the one walked out of", async () => {
      const present = await running("old", ["a", "b"]);
      await leave("old", "a", present);
      await leave("old", "b", present);
      // Within the 20 seconds, a starts somewhere else: a has given up, b may still come back.
      later(3_000);
      as("a", "new");
      expect((await server.arrive()).ok).toBe(true);
      expect(world.users.a.games).toBeUndefined();
      expect(world.users.a.activeRoom).toBe("new");
      // b does not come back: the old match ends and both take the loss; a's new match is still theirs.
      later(20_000);
      as("visitor");
      await server.ladder();
      expect(world.users.a).toMatchObject({ games: 1, rating: 980, activeRoom: "new" });
      expect(world.users.b).toMatchObject({ games: 1, rating: 980 });
    });

    it("a lone coach's surrender is paid when it is given, before the room is gone", async () => {
      const present = await running("quit", ["a"]);
      as("a", "quit");
      await server.quit();
      expect(world.users.a).toMatchObject({ games: 1, rating: 980 });
      await leave("quit", "a", present);
      as("a");
      expect(await server.profile()).toMatchObject({ games: 1, rating: 980 });
      expect(world.collections.savedMatches?.has("quit")).not.toBe(true);
    });

    it("a coach who leaves while a team mate plays on loses through the room's own clock", async () => {
      const present = await running("mate", ["a", "b"]);
      await leave("mate", "a", present);
      // b is still in the room, so the copy is not waiting to be decided without it.
      expect(world.collections.savedMatches?.get("mate")?.due).toBe(0);
      later(21_000);
      await tick("mate");
      const m = JSON.parse(String(world.rooms.mate.match)) as { players: { id: string; place: number; surrendered: boolean }[] };
      expect(m.players.find((p) => p.id === "a")).toMatchObject({ place: 2, surrendered: true });
      expect(m.players.find((p) => p.id === "b")).toMatchObject({ place: 0 });
    });
  });

  describe("content", () => {
    it("an expedition room is the starter's alone, and its stage is the run's", async () => {
      as("a");
      const run = await server.startExpedition();
      expect(run).toMatchObject({ stage: 1, lives: 3 });
      // Someone else cannot take the seat.
      as("b", run.roomId);
      expect((await server.arrive()).ok).toBe(false);
      as("a", run.roomId);
      const here = await server.arrive();
      expect(here.ok).toBe(true);
      expect(here.match).toMatchObject({ mode: "expedition", stage: 1, phase: "ban" });
      expect(here.match?.players.filter((p) => p.bot).length).toBe(3);
      // Giving up costs a life; the next stage room starts at the same stage.
      await server.quit();
      as("a");
      expect((await server.profile()) as unknown).toMatchObject({ expedition: { stage: 1, lives: 2 } });
      // An old expedition room cannot be entered again.
      as("a", run.roomId);
      delete world.rooms[run.roomId];
      expect((await server.arrive()).ok).toBe(false);
    });

    it("empty seats in a ranked match are taken by recorded coaches of other players", async () => {
      world.collections.records = new Map([
        ["r1", { __id: "r1", account: "zed", key: 1, name: "Zed", rating: 1010, ban: "valkyrie", champs: ["wing_knight", "verdandi"], sets: [{ tactic: "guard", item: "" }], at: 5, plays: 0, wins: 0 }],
      ]);
      as("a", "rk");
      const here = await server.arrive();
      expect(here.match?.players.length).toBe(1);
      expect(here.match?.players[0].own).toContain("ogre_bomber");
      const m = JSON.parse(String(world.rooms.rk.match)) as { endsAt: number };
      m.endsAt = Date.now() - 1;
      world.rooms.rk.match = JSON.stringify(m);
      const started = await server.peek();
      expect(started?.phase).toBe("ban");
      const seated = JSON.parse(String(world.rooms.rk.match)) as { players: { name: string; rec?: { id: string } }[] };
      expect(seated.players.find((p) => p.rec)?.name).toBe("Zed");
      // The account behind the record is not in the match.
      expect(String(world.rooms.rk.match)).not.toContain("zed");
    });

    it("buys a champion with gold the server paid", async () => {
      world.users.a = { gold: 500 };
      as("a");
      await expect(server.buy("valkyrie")).rejects.toThrow("noGold");
      const p = await server.buy("ghost_knight_greatsword");
      expect(p.owned).toContain("ghost_knight_greatsword");
      expect(p.gold).toBe(100);
    });

    it("opens a chest the account pays for, with the server's own seed", async () => {
      world.users.a = { gold: 500 };
      as("a");
      const { profile, rolls } = await server.openChest("normal", false);
      expect(rolls.length).toBe(1);
      expect(profile.gold).toBeGreaterThanOrEqual(100);
      expect(profile.gold).toBeLessThanOrEqual(200);
      expect(Object.keys(profile.shards).length).toBeGreaterThan(0);
    });

    it("awakens and aims shards for the caller's own account", async () => {
      world.users.a = { shards: { ogre_bomber: 20 } };
      as("a");
      expect((await server.awaken("ogre_bomber")).stars.ogre_bomber).toBe(1);
      expect((await server.setShardTarget("valkyrie")).shardTarget).toBe("valkyrie");
    });

    it("pays a VX Shop purchase to the buyer once", async () => {
      as("someone-else");
      await server.$onItemPurchased({ account: "buyer", purchaseId: "t1", productId: "crystal_m", quantity: 1 });
      await server.$onItemPurchased({ account: "buyer", purchaseId: "t1", productId: "crystal_m", quantity: 1 });
      expect(world.users.buyer.crystals).toBe(500);
      expect(world.users["someone-else"]?.crystals).toBeUndefined();
    });

    it("pays the caller's attendance once a day, and no unfinished mission", async () => {
      world.users.a = {};
      as("a");
      const { profile } = await server.claimAttendance();
      expect(profile.gold).toBe(100);
      expect(profile.attendance).toEqual({ step: 1, ready: false });
      await expect(server.claimAttendance()).rejects.toThrow("attendanceTaken");
      await expect(server.claimMission(0)).rejects.toThrow("missionNotDone");
    });

    it("counts the caller's first steps into a tally with no account in it", async () => {
      as("funnel-a");
      await server.mark("open");
      await server.mark("open");
      await server.mark("bogus");
      as("funnel-b");
      await server.mark("open");
      const stats = await server.funnelStats();
      expect(stats[0].counts).toEqual({ open: 2 });
      expect(JSON.stringify(stats)).not.toContain("funnel-a");
    });

    it("refuses an ad claim with nothing to pay", async () => {
      world.users.a = {};
      as("a");
      await expect(server.claimAd("gold2x", "nope", "r1")).rejects.toThrow("badAction");
    });
  });
});
