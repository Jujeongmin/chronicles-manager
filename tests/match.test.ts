import { describe, expect, it } from "vitest";
import { BOARD_SLOTS, simulate, traits } from "../src/game/rules/battle";
import { equip } from "../src/game/rules/items";
import {
  BENCH_SLOTS, MAX_PLAYERS, RuleError, act, advance, alive, boardCount, forfeit, join, newMatch, player, type MatchState,
} from "../src/game/rules/match";
import { POOL_COPIES, UNITS } from "../src/game/rules/units";

const HOUR = 3_600_000;

// Runs a match with the given humans (who never act, so a bot plays for nobody: they just get
// auto-filled boards) until it ends, jumping the clock to each phase end.
function playOut(m: MatchState, maxSteps = 400): number {
  let now = 0;
  let steps = 0;
  while (m.phase !== "over" && steps++ < maxSteps) {
    now = Math.max(now, m.endsAt);
    advance(m, now);
  }
  return steps;
}

function code(fn: () => void): string {
  try {
    fn();
    return "";
  } catch (e) {
    return e instanceof RuleError ? e.code : String(e);
  }
}

function totalCopies(m: MatchState): Record<string, number> {
  const out: Record<string, number> = { ...m.pool };
  for (const p of m.players) {
    for (const id of p.shop) if (id) out[id]++;
    for (const id of p.offer) out[id]++;
    for (const q of [...p.board, ...p.bench]) if (q) out[q.id] += q.star >= 3 ? 9 : q.star === 2 ? 3 : 1;
  }
  return out;
}

describe("match", () => {
  it("fills a lobby with bots and plays to a single winner", () => {
    const m = newMatch("t1", 1234, 0);
    expect(join(m, "alice", "Alice")).toBe(true);
    playOut(m);
    expect(m.phase).toBe("over");
    expect(m.players).toHaveLength(MAX_PLAYERS);
    expect(m.players.map((p) => p.place).sort()).toEqual([1, 2, 3, 4]);
    expect(m.round).toBeGreaterThan(8);
  });

  it("never creates or loses unit copies", () => {
    const m = newMatch("t2", 99, 0);
    join(m, "alice", "Alice");
    let now = 0;
    for (let i = 0; i < 40 && m.phase !== "over"; i++) {
      now = Math.max(now, m.endsAt);
      advance(m, now);
      const copies = totalCopies(m);
      for (const def of UNITS) expect(copies[def.id], def.id).toBe(POOL_COPIES[def.cost]);
    }
  });

  it("is the same match from the same seed", () => {
    const a = newMatch("t3", 7, 0);
    const b = newMatch("t3", 7, 0);
    join(a, "alice", "Alice");
    join(b, "alice", "Alice");
    playOut(a);
    playOut(b);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("checks shopping actions", () => {
    const m = newMatch("t4", 5, 0);
    join(m, "alice", "Alice");
    join(m, "bob", "Bob");
    advance(m, HOUR);
    expect(m.phase).toBe("shop");
    const p = player(m, "alice")!;
    expect(p.offer).toHaveLength(3);
    act(m, "alice", { t: "pick", i: 2 });
    expect(p.offer).toHaveLength(0);
    expect(code(() => act(m, "alice", { t: "pick", i: 0 }))).toBe("badAction");
    expect(code(() => act(m, "nobody", { t: "reroll" }))).toBe("notInMatch");
    p.gold = 0;
    expect(code(() => act(m, "alice", { t: "reroll" }))).toBe("noGold");
    expect(code(() => act(m, "alice", { t: "buy", slot: 0 }))).toBe("noGold");
    p.gold = 50;
    act(m, "alice", { t: "buy", slot: 0, to: { zone: "bench", i: 3 } });
    expect(p.bench[3]).toBeTruthy();
    // Level 1 holds one unit, already placed at the start.
    expect(boardCount(p.board)).toBe(1);
    expect(code(() => act(m, "alice", { t: "move", from: { zone: "bench", i: 3 }, to: { zone: "board", i: 5 } }))).toBe("boardFull");
    act(m, "alice", { t: "xp" });
    expect(p.level).toBe(3);
    act(m, "alice", { t: "move", from: { zone: "bench", i: 3 }, to: { zone: "board", i: 5 } });
    expect(boardCount(p.board)).toBe(2);
    const gold = p.gold;
    act(m, "alice", { t: "sell", from: { zone: "board", i: 5 } });
    expect(p.gold).toBeGreaterThan(gold);
    expect(code(() => act(m, "alice", { t: "move", from: { zone: "bench", i: BENCH_SLOTS }, to: { zone: "board", i: 0 } }))).toBe("badPlace");
  });

  it("merges three of a kind with their items", () => {
    const m = newMatch("t5", 11, 0);
    join(m, "alice", "Alice");
    advance(m, HOUR);
    const p = player(m, "alice")!;
    p.bench[0] = { id: "boar_club", star: 1, items: ["sword"] };
    p.bench[1] = { id: "boar_club", star: 1, items: [] };
    p.shop[0] = "boar_club";
    p.gold = 10;
    act(m, "alice", { t: "buy", slot: 0 });
    const merged = [...p.board, ...p.bench].filter((q) => q?.id === "boar_club");
    expect(merged).toEqual([{ id: "boar_club", star: 2, items: ["sword"] }]);
  });

  it("combines two components into a finished item", () => {
    expect(equip(["sword"], "vest")).toEqual(["sword+vest"]);
    expect(equip(["bow+sword", "rod+rod", "vest+vest"], "belt+belt")).toBeNull();
    expect(equip(["bow+sword"], "tear")).toEqual(["bow+sword", "tear"]);
  });

  it("lets everyone shop until the timer, and ends the shop early when every human is ready", () => {
    const m = newMatch("t6", 3, 0);
    join(m, "alice", "Alice");
    join(m, "bob", "Bob");
    advance(m, HOUR);
    const t = HOUR + 1000;
    expect(advance(m, t)).toBe(false);
    act(m, "alice", { t: "ready" });
    expect(advance(m, t)).toBe(false);
    act(m, "bob", { t: "ready" });
    expect(advance(m, t)).toBe(true);
    expect(m.phase).toBe("battle");
  });

  it("gives items on monster rounds and hands a leaver's seat to a bot", () => {
    const m = newMatch("t7", 21, 0);
    join(m, "alice", "Alice");
    join(m, "bob", "Bob");
    advance(m, HOUR);
    advance(m, m.endsAt); // to battle (round 1 is a monster round)
    expect(m.fights.every((f) => f.b === "pve")).toBe(true);
    advance(m, m.endsAt); // settle, shop 2
    expect(player(m, "alice")!.items.length).toBeGreaterThan(0);
    forfeit(m, "bob");
    expect(player(m, "bob")!.place).toBe(MAX_PLAYERS);
    expect(alive(m)).toHaveLength(3);
  });

  it("counts traits once per distinct unit", () => {
    const team = new Array(BOARD_SLOTS).fill(null);
    team[0] = { id: "boar_club", star: 1 };
    team[1] = { id: "boar_club", star: 1 };
    team[2] = { id: "boar_hammer", star: 1 };
    const boar = traits(team).find((t) => t.trait === "boar")!;
    expect(boar.count).toBe(2);
    expect(boar.level).toBe(1);
  });

  it("keeps fights from stalling and higher-cost teams ahead", () => {
    let expensiveWins = 0;
    const games = 60;
    for (let s = 0; s < games; s++) {
      const cheap = new Array(BOARD_SLOTS).fill(null);
      const dear = new Array(BOARD_SLOTS).fill(null);
      const ones = UNITS.filter((d) => d.cost === 1);
      const fours = UNITS.filter((d) => d.cost === 4);
      for (let i = 0; i < 5; i++) {
        cheap[i] = { id: ones[(s + i) % ones.length].id, star: 2 };
        dear[i] = { id: fours[(s + i) % fours.length].id, star: 1 };
      }
      const r = simulate(cheap, dear, s);
      expect(r.ticks).toBeLessThanOrEqual(1400);
      if (r.winner === 1) expensiveWins++;
    }
    expect(expensiveWins / games).toBeGreaterThan(0.5);
  });
});
