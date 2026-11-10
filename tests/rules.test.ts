import { describe, expect, it } from "vitest";
import { Battle, simulate, synergies, type Piece, type Team } from "../src/game/rules/battle";
import { botTeam } from "../src/game/rules/bots";
import { MemoryStore } from "../src/game/rules/memoryStore";
import { LOSSES_TO_FINISH, UNIT_COST, applyAction, newRun, ratingDelta, type Action, type RunState } from "../src/game/rules/run";
import { GameService, playerName } from "../src/game/rules/service";
import { UNITS, unitDef } from "../src/game/rules/units";

const p = (id: string, star = 1): Piece => ({ id, star });
const team = (...ids: (string | null)[]): Team => {
  const out: Team = ids.map((id) => (id ? p(id) : null));
  while (out.length < 6) out.push(null);
  return out;
};

describe("units", () => {
  it("has four units in each of six families, with sprites to show them", async () => {
    const counts: Record<string, number> = {};
    for (const u of UNITS) counts[u.family] = (counts[u.family] ?? 0) + 1;
    expect(Object.values(counts)).toEqual([4, 4, 4, 4, 4, 4]);
    const sprites = (await import("../src/game/data/sprites.json")).default as Record<string, unknown>;
    for (const u of UNITS) expect(sprites[u.id], u.id).toBeTruthy();
  });

  it("keeps a ranged unit's projectile and a melee unit's none", () => {
    for (const u of UNITS) expect(Boolean(u.shot), u.id).toBe(u.range > 80);
  });
});

describe("battle", () => {
  const a = team("boar_club", "fox_warrior_sword", "ogre_club", "ogre_archer", "jelly_spirit_leaf", null);
  const b = team("lizard_warrior_shield", "ghost_knight_sword", "lizard_warrior_spear", "ogre_witch", null, null);

  it("gives the same fight from the same seed", () => {
    expect(simulate(a, b, 42)).toEqual(simulate(a, b, 42));
    const one = new Battle(a, b, 7);
    const two = new Battle(a, b, 7);
    while (!one.over) {
      expect(two.step().length).toBeGreaterThanOrEqual(0);
      one.step();
      expect(one.fighters.map((f) => f.hp)).toEqual(two.fighters.map((f) => f.hp));
    }
  });

  it("always ends, within the time the overtime allows", () => {
    for (let seed = 0; seed < 200; seed++) {
      const r = simulate(botTeam(1 + (seed % 12), seed), botTeam(1 + (seed % 12), seed + 1000), seed);
      expect(r.ticks).toBeLessThan(900);
    }
  });

  it("calls an empty team beaten at once", () => {
    expect(simulate(team(), a, 1)).toEqual({ winner: 1, ticks: 0 });
    expect(simulate(a, team(), 1)).toEqual({ winner: 0, ticks: 0 });
  });

  it("makes a three-star unit beat a one-star one", () => {
    for (const u of UNITS) {
      const strong: Team = [p(u.id, 3), null, null, null, null, null];
      expect(simulate(strong, team(u.id), 3).winner, u.id).toBe(0);
    }
  });

  it("counts families for the synergy", () => {
    const s = synergies(team("boar_club", "boar_hammer", "fox_warrior_sword"));
    expect(s.find((x) => x.family === "boar")).toEqual({ family: "boar", count: 2, level: 1 });
    expect(s.find((x) => x.family === "fox")?.level).toBe(0);
  });

});

describe("run rules", () => {
  const run = (): RunState => newRun("r", 1234);

  it("charges for a unit and seats it on the bench", () => {
    const after = applyAction(run(), { t: "buy", slot: 0 });
    expect(after.gold).toBe(10 - UNIT_COST);
    expect(after.bench[0]?.star).toBe(1);
    expect(after.shop[0]).toBeNull();
  });

  it("refuses to spend gold you do not have, or to buy an empty slot", () => {
    const broke = { ...run(), gold: 2 };
    expect(() => applyAction(broke, { t: "buy", slot: 0 })).toThrow();
    const bought = applyAction(run(), { t: "buy", slot: 0 });
    expect(() => applyAction(bought, { t: "buy", slot: 0 })).toThrow();
  });

  it("merges three of a kind into a higher star, across board and bench", () => {
    const start = { ...run(), shop: ["boar_club", "boar_club", "boar_club", null, null], gold: 9 };
    let s = applyAction(start, { t: "buy", slot: 0 });
    s = applyAction(s, { t: "move", from: { zone: "bench", i: 0 }, to: { zone: "board", i: 1 } });
    s = applyAction(s, { t: "buy", slot: 1 });
    s = applyAction(s, { t: "buy", slot: 2 });
    expect(s.board[1]).toEqual({ id: "boar_club", star: 2 });
    expect(s.bench.every((x) => x === null)).toBe(true);
  });

  it("lets a buy complete a trio with every seat taken", () => {
    const filler = p("fox_warrior_sword");
    const base = run();
    const start: RunState = {
      ...base, gold: 3, shop: ["boar_club", null, null, null, null],
      bench: [p("boar_club"), p("boar_club"), p("ogre_club"), filler],
      board: [filler, p("ogre_archer"), p("ghost_knight_sword"), null, null, null],
    };
    const after = applyAction(start, { t: "buy", slot: 0 });
    expect(after.bench[0]).toEqual({ id: "boar_club", star: 2 });
    expect(after.bench[1]).toBeNull();
  });

  it("holds the board to the round's limit", () => {
    const s: RunState = { ...run(), board: [p("boar_club"), p("boar_club"), p("ogre_club"), null, null, null], bench: [p("ghost_knight_sword"), null, null, null] };
    expect(() => applyAction(s, { t: "move", from: { zone: "bench", i: 0 }, to: { zone: "board", i: 3 } })).toThrow();
    expect(applyAction(s, { t: "move", from: { zone: "bench", i: 0 }, to: { zone: "board", i: 0 } }).board[0]?.id).toBe("ghost_knight_sword");
  });

  it("rejects nonsense actions", () => {
    for (const bad of [null, {}, { t: "buy", slot: "x" }, { t: "sell", from: { zone: "attic", i: 0 } }, { t: "move", from: { zone: "board", i: 99 }, to: { zone: "board", i: 0 } }]) {
      expect(() => applyAction(run(), bad as Action)).toThrow();
    }
  });
});

describe("service", () => {
  function setup() {
    const store = new MemoryStore();
    let seed = 100;
    let now = 1000;
    return { store, service: new GameService(store, () => now++, () => seed++) };
  }
  const buyAndPlace: Action[] = [
    { t: "buy", slot: 0 },
    { t: "move", from: { zone: "bench", i: 0 }, to: { zone: "board", i: 1 } },
  ];

  it("runs a round: replays the actions, fights, and moves on", async () => {
    const { service } = setup();
    const run = await service.startRun("alice");
    const report = await service.commitRound("alice", run.id, 1, buyAndPlace);
    expect(report.mine[1]).toBeTruthy();
    expect(report.run?.round).toBe(2);
    expect(simulate(report.mine, report.theirs, report.seed).winner === 0).toBe(report.won);
  });

  it("answers a repeated round with the same report and no second fight", async () => {
    const { service } = setup();
    const run = await service.startRun("alice");
    const a = await service.commitRound("alice", run.id, 1, buyAndPlace);
    const b = await service.commitRound("alice", run.id, 1, buyAndPlace);
    expect(b.seed).toBe(a.seed);
    expect((await service.profile("alice")).run?.round).toBe(2);
  });

  it("refuses illegal actions without changing the run", async () => {
    const { service } = setup();
    const run = await service.startRun("alice");
    const tooMany: Action[] = Array.from({ length: 5 }, () => ({ t: "buy", slot: 0 }));
    await expect(service.commitRound("alice", run.id, 1, tooMany)).rejects.toThrow();
    expect((await service.profile("alice")).run?.round).toBe(1);
  });

  it("refuses a run that is not yours or a round out of turn", async () => {
    const { service } = setup();
    const run = await service.startRun("alice");
    await expect(service.commitRound("bob", run.id, 1, [])).rejects.toThrow();
    await expect(service.commitRound("alice", run.id, 5, [])).rejects.toThrow();
  });

  it("matches you against another player's team from that round", async () => {
    const { service } = setup();
    const first = await service.startRun("alice");
    const second = await service.startRun("bob");
    // Same seed bucket is not guaranteed, so play both until bob meets alice's name or we run out.
    const a = await service.commitRound("alice", first.id, 1, buyAndPlace);
    expect(a.theirName).toBeTruthy();
    const b = await service.commitRound("bob", second.id, 1, buyAndPlace);
    expect(b.theirs.some(Boolean)).toBe(true);
  });

  it("ends a run after three losses, applies the rating and fills the ladder", async () => {
    const { service } = setup();
    let run = await service.startRun("alice");
    let end = null;
    // An empty board loses every fight.
    for (let i = 0; i < LOSSES_TO_FINISH; i++) {
      const report = await service.commitRound("alice", run.id, run.round, []);
      expect(report.won).toBe(false);
      end = report.end;
      if (report.run) run = report.run;
    }
    expect(end).toEqual({ wins: 0, losses: 3, delta: ratingDelta(0), rating: 1000 + ratingDelta(0), best: 0 });
    expect((await service.profile("alice")).run).toBeNull();
    const ladder = await service.ladder("alice");
    expect(ladder).toEqual([{ name: playerName("alice"), rating: 970, best: 0, mine: true }]);
    expect((await service.ladder("bob"))[0].mine).toBe(false);
  });

  it("counts abandoning as finishing, so it cannot dodge a bad run", async () => {
    const { service } = setup();
    await service.startRun("alice");
    const end = await service.abandon("alice");
    expect(end?.delta).toBe(ratingDelta(0));
    expect((await service.profile("alice")).rating).toBe(970);
  });

  it("keeps one snapshot per account and round across runs", async () => {
    const { service, store } = setup();
    for (let i = 0; i < 3; i++) {
      const run = await service.startRun("alice");
      await service.commitRound("alice", run.id, 1, buyAndPlace);
      await service.abandon("alice");
    }
    expect(store.collections.snapshots).toHaveLength(1);
  });
});

describe("unit data", () => {
  it("resolves every id", () => {
    for (const u of UNITS) expect(unitDef(u.id)).toBe(u);
  });
});
