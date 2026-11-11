import { beforeAll, beforeEach, describe, expect, it } from "vitest";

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
    getCollectionItems: async (name: string, options: { filters?: { field: string; value: unknown }[]; orderBy?: { field: string }[]; limit?: number }) => {
      let rows = [...table(name).values()];
      for (const f of options.filters ?? []) rows = rows.filter((r) => r[f.field] === f.value);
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
  arrive(): Promise<{ ok: boolean; reason?: string; match?: { phase: string; rev: number; settled: boolean } }>;
  quit(): Promise<unknown>;
  peek(): Promise<{ phase: string; rev: number; settled: boolean } | null>;
  resume(): Promise<{ roomId: string } | null>;
  profile(): Promise<{ games: number; rating: number }>;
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
});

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
    const present = await seated("back", ["a", "b"]);
    as("a", "back");
    // Two coaches and no more coming: the lobby runs out and bots take the other seats.
    const m = JSON.parse(String(world.rooms.back.match)) as { endsAt: number };
    m.endsAt = Date.now() - 1;
    world.rooms.back.match = JSON.stringify(m);
    expect((await server.peek())?.phase).toBe("ban");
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
});
