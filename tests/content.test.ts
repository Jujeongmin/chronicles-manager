import { describe, expect, it } from "vitest";
import {
  act, advance, CHAMP_LEVEL_MAX, champLevel, champPiece, champStars, cleanStars, CHAMPIONS, EXPEDITION_LIVES, forfeit, join, mayBan, mayPick, newMatch, picker, player, RuleError, setsToWin, STARTER_CHAMPIONS, suggest, teamBoard, teamPower,
  type Ghost, type MatchState,
} from "../src/game/rules/match";
import { hashText } from "../src/game/rules/rng";
import { MemoryStore } from "../src/game/rules/memoryStore";
import { Battle } from "../src/game/rules/battle";
import { levelLift, starLift, starSkill } from "../src/game/rules/economy";
import { AccountService, ghostOf, championPrice, GOLD_RANKED_LOSS, GOLD_RANKED_WIN, GOLD_STAGE_BASE, GOLD_STAGE_STEP, levelPrice, RECORDS, START_RATING } from "../src/game/rules/service";

function playOut(m: MatchState, start = 0, maxSteps = 800): number {
  let now = start;
  let steps = 0;
  while (m.phase !== "over" && steps++ < maxSteps) {
    now = Math.max(now + 1500, Math.min(m.endsAt, now + 1500));
    advance(m, now);
  }
  return now;
}

function code(fn: () => void): string {
  try {
    fn();
    return "";
  } catch (e) {
    return e instanceof RuleError ? e.code : String(e);
  }
}

const record = (id: string, owner: string, name: string, champs: string[], ban = "valkyrie"): Ghost => ({
  id, key: hashText(owner), name, rating: 1000, ban, champs,
  sets: [{ tactic: "guard", item: "" }, { tactic: "hunt", item: "" }, { tactic: "assault", item: "" }],
});

describe("recorded coaches", () => {
  it("fill empty seats under their player's name, ban and pick what their player did, and give their orders", () => {
    const m = newMatch("g", 5, 0);
    m.ghosts = [
      record("r1", "someone", "Ann", ["wing_knight", "verdandi"], "sea_god_ran"),
      record("r2", "other", "Bob", ["ghost_knight_rider", "white_lion_knight"], "fox_warrior_chief"),
    ];
    // Me owns only the starters, so nobody else takes the records' champions first.
    join(m, "me", "Me", STARTER_CHAMPIONS);
    advance(m, 20_000);
    act(m, "me", { t: "ban", id: "ogre_chief" });
    const ann = m.players.find((p) => p.name === "Ann");
    const bob = m.players.find((p) => p.name === "Bob");
    expect(ann?.rec?.id).toBe("r1");
    expect(bob?.rec?.id).toBe("r2");
    // The fourth seat is a plain bot; the records list is not kept on the match.
    expect(m.players.filter((p) => p.bot && !p.rec).length).toBe(1);
    expect(m.ghosts).toBeUndefined();
    playOut(m, 20_000);
    expect(m.bans).toContain("sea_god_ran");
    expect(m.bans).toContain("fox_warrior_chief");
    expect(ann?.champs).toEqual(["wing_knight", "verdandi"]);
    // Bob's second champion may have been banned by the other team; his first was open.
    expect(bob?.champs[0]).toBe("ghost_knight_rider");
    if (!m.bans.includes("white_lion_knight")) expect(bob?.champs[1]).toBe("white_lion_knight");
    // Their orders, set by set.
    const fight = m.fights[0];
    const annSide = ann?.team === 0 ? fight.left : fight.right;
    expect(annSide.filter(Boolean).some((q) => q?.id === "wing_knight" && q.tactic === "guard")).toBe(true);
  });

  it("a coach never meets their own record", () => {
    const m = newMatch("g2", 5, 0);
    m.ghosts = [record("mine", "me", "MeBefore", ["wing_knight", "verdandi"])];
    join(m, "me", "Me");
    advance(m, 20_000);
    expect(m.players.some((p) => p.rec)).toBe(false);
  });
});

describe("owning champions", () => {
  it("a coach picks only champions they own, and borrows any once none they own is open", () => {
    const m = newMatch("o", 3, 0);
    const own = ["wing_knight", "verdandi"];
    join(m, "me", "Me", own);
    join(m, "b", "B");
    join(m, "c", "C");
    join(m, "d", "D");
    advance(m, 0);
    for (const [who, id] of [["me", "valkyrie"], ["b", "sea_god_ran"], ["c", "fox_warrior_chief"], ["d", "fox_warrior_hookaxe"]]) act(m, who, { t: "ban", id });
    advance(m, 1);
    expect(picker(m)?.id).toBe("me");
    const me = player(m, "me")!;
    expect(code(() => act(m, "me", { t: "pick", id: "ogre_bomber" }))).toBe("notOwned");
    // Both owned champions taken by others: then any open one may be picked.
    m.players[1].champs.push("wing_knight");
    m.players[2].champs.push("verdandi");
    expect(mayPick(m, me, "ogre_bomber")).toBe(true);
    act(m, "me", { t: "pick", id: "ogre_bomber" });
    expect(me.champs).toEqual(["ogre_bomber"]);
  });

  it("a coach bans only champions the enemy team owns (bots own every champion)", () => {
    const m = newMatch("ob", 4, 0);
    join(m, "me", "Me", STARTER_CHAMPIONS);
    join(m, "b", "B", STARTER_CHAMPIONS);
    join(m, "c", "C", ["valkyrie", "verdandi"]);
    join(m, "d", "D", ["wing_knight"]);
    advance(m, 0);
    const me = player(m, "me")!;
    expect(mayBan(m, me, "ogre_bomber")).toBe(false);
    expect(code(() => act(m, "me", { t: "ban", id: "ogre_bomber" }))).toBe("notTheirs");
    expect(mayBan(m, me, "wing_knight")).toBe(true);
    act(m, "me", { t: "ban", id: "valkyrie" });
    expect(me.ban).toBe("valkyrie");
    // A bot on the enemy team could pick anything, so anything may be banned.
    delete player(m, "d")!.own;
    expect(mayBan(m, player(m, "b")!, "ogre_bomber")).toBe(true);
  });

  it("bots own the starters and a few more, more with each expedition stage", () => {
    const seated = (m: MatchState) => {
      join(m, "me", "Me", STARTER_CHAMPIONS);
      advance(m, m.endsAt);
      return m.players.filter((p) => p.bot);
    };
    const first = seated(newMatch("bx1", 5, 0, "expedition", 1));
    for (const b of first) expect([...(b.own ?? [])].sort()).toEqual([...STARTER_CHAMPIONS].sort());
    const third = seated(newMatch("bx3", 5, 0, "expedition", 3));
    for (const b of third) expect(b.own?.length).toBe(STARTER_CHAMPIONS.length + 4);
    const ranked = newMatch("br", 5, 0);
    const bots = seated(ranked);
    expect(bots[0].own?.length).toBe(STARTER_CHAMPIONS.length + 4);
    // Every bot still bans, from what the other team owns.
    expect(ranked.phase).toBe("ban");
    // Tips always name three champions the enemy can pick, even with none of the strongest among them.
    const stage1 = newMatch("bx0", 5, 0, "expedition", 1);
    join(stage1, "me", "Me", STARTER_CHAMPIONS);
    advance(stage1, stage1.endsAt);
    const tips = suggest(stage1, player(stage1, "me")!);
    expect(tips.length).toBe(3);
    for (const tip of tips) expect(STARTER_CHAMPIONS).toContain(tip.id);
    act(ranked, "me", { t: "ban", id: STARTER_CHAMPIONS[0] });
    advance(ranked, ranked.endsAt);
    expect(ranked.bans.length).toBe(4);
  });

  it("a coach who lets the clock run out gets one of their own champions", () => {
    const m = newMatch("o2", 9, 0);
    join(m, "me", "Me", STARTER_CHAMPIONS);
    playOut(m, 0);
    const me = player(m, "me")!;
    for (const id of me.champs) expect(STARTER_CHAMPIONS).toContain(id);
  });
});

describe("tutorial match", () => {
  it("is always won: the enemy team is weak", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const m = newMatch(`t${seed}`, seed, 0);
      m.easy = true;
      join(m, "me", "Me", STARTER_CHAMPIONS);
      advance(m, m.endsAt);
      playOut(m, m.endsAt);
      expect(m.phase).toBe("over");
      expect(player(m, "me")?.place).toBe(1);
    }
  });
});

describe("expedition", () => {
  it("is one coach and bots, starts at once, and one set decides it", () => {
    const m = newMatch("x1", 4, 1000, "expedition", 2);
    expect(join(m, "me", "Me")).toBe(true);
    expect(join(m, "other", "Other")).toBe(false);
    expect(setsToWin(m)).toBe(1);
    advance(m, 1000);
    expect(m.phase).toBe("ban");
    expect(m.players.filter((p) => p.bot).length).toBe(3);
    playOut(m, 1000);
    expect(m.phase).toBe("over");
    expect(m.fights.length).toBe(1);
    expect(Math.max(...m.score)).toBe(1);
  });

  it("starts the enemy weak, makes it stronger stage by stage, and from the sixth stage gives it items", () => {
    const early = newMatch("x2", 4, 0, "expedition", 1);
    const late = newMatch("x3", 4, 0, "expedition", 6);
    expect(teamPower(early, 1)).toBeCloseTo(0.6);
    expect(teamPower(late, 1)).toBeCloseTo(0.8);
    expect(teamPower(late, 0)).toBe(1);
    join(late, "me", "Me");
    playOut(late, 0);
    const enemy = late.fights[0].right.filter(Boolean);
    // Stage 6: one item each beyond nothing (the set's own offer is one more).
    for (const q of enemy) expect((q?.items ?? []).length).toBeGreaterThanOrEqual(1);
    const ours = teamBoard(late, 0).filter(Boolean);
    const theirs = teamBoard(late, 1).filter(Boolean);
    expect(theirs[0]?.boost ?? 0).toBeGreaterThan(0);
    expect(ours.length).toBe(4);
  });
});

describe("accounts: gold, champions, levels, expedition, records", () => {
  function rankedOver(id: string, winner: "ann" | "bob"): MatchState {
    const m = newMatch(id, 11, 0);
    join(m, "ann", "Ann", STARTER_CHAMPIONS);
    join(m, "x", "X");
    join(m, "bob", "Bob", STARTER_CHAMPIONS);
    join(m, "y", "Y");
    playOut(m, 0);
    // The result is set by hand so the test knows who won.
    const annTeam = player(m, "ann")!.team;
    m.winner = winner === "ann" ? annTeam : annTeam === 0 ? 1 : 0;
    for (const p of m.players) p.place = p.team === m.winner ? 1 : 2;
    return m;
  }

  it("pays gold for ranked matches, and buys champions with it", async () => {
    const store = new MemoryStore();
    const accounts = new AccountService(store, () => 1);
    const start = await accounts.profile("ann");
    expect(start.owned).toEqual(CHAMPIONS.filter((c) => STARTER_CHAMPIONS.includes(c)));
    expect(start.gold).toBe(0);
    await accounts.settle(rankedOver("m1", "ann"));
    await accounts.settle(rankedOver("m2", "bob"));
    const ann = await accounts.profile("ann");
    expect(ann.gold).toBe(GOLD_RANKED_WIN + GOLD_RANKED_LOSS);
    await expect(accounts.buy("ann", "valkyrie")).rejects.toThrow("noGold");
    await expect(accounts.buy("ann", "ogre_bomber")).rejects.toThrow("alreadyOwned");
    await store.setUser("ann", { gold: 1000 });
    const after = await accounts.buy("ann", "valkyrie");
    expect(after.owned).toContain("valkyrie");
    expect(after.gold).toBe(1000 - championPrice("valkyrie"));
  });

  it("raises an owned champion's level with gold, up to the most", async () => {
    const store = new MemoryStore();
    const accounts = new AccountService(store, () => 1);
    await expect(accounts.upgrade("ann", "ogre_bomber")).rejects.toThrow("noGold");
    await expect(accounts.upgrade("ann", "valkyrie")).rejects.toThrow("notOwned");
    await store.setUser("ann", { gold: 99999, shards: { ogre_bomber: 999 } });
    let gold = 99999;
    for (let level = 1; level < CHAMP_LEVEL_MAX; level++) {
      const p = await accounts.upgrade("ann", "ogre_bomber");
      gold -= levelPrice(level);
      expect(p.levels.ogre_bomber).toBe(level + 1);
      expect(p.gold).toBe(gold);
    }
    await expect(accounts.upgrade("ann", "ogre_bomber")).rejects.toThrow("maxLevel");
    // Settling a match no longer touches levels.
    await accounts.settle(rankedOver("m1", "ann"));
    expect((await accounts.profile("ann")).levels.ogre_bomber).toBe(CHAMP_LEVEL_MAX);
  });

  it("fights a levelled champion stronger, in every mode; a borrowed one at level 1", () => {
    const m = newMatch("lv", 3, 0);
    join(m, "me", "Me", STARTER_CHAMPIONS, { ogre_bomber: 5, valkyrie: 5 });
    const me = player(m, "me")!;
    expect(champLevel(me, "ogre_bomber")).toBe(5);
    // Not owned: a level stored for it does not count.
    expect(champLevel(me, "valkyrie")).toBe(1);
    const base = champPiece("ogre_bomber", []).boost ?? 1;
    const lifted = champPiece("ogre_bomber", [], "none", 1, 5).boost ?? 1;
    expect(lifted / base).toBeCloseTo(levelLift(5), 2);
    me.champs = ["ogre_bomber"];
    me.gear = [[]];
    const piece = teamBoard(m, me.team).find((q) => q?.id === "ogre_bomber");
    expect(piece?.boost).toBeCloseTo(lifted, 3);
  });

  it("keeps a ranked coach's play as a record, and counts it when others meet it", async () => {
    const store = new MemoryStore();
    const accounts = new AccountService(store, () => 1);
    const m = rankedOver("m1", "ann");
    await accounts.settle(m);
    // Four coaches (ann, x, bob, y), four records.
    const rows = store.collections[RECORDS] ?? [];
    expect(rows.length).toBe(4);
    const annRow = rows.find((r) => r.account === "ann")!;
    expect(annRow.champs).toEqual(player(m, "ann")!.champs);
    expect((annRow.sets as unknown[]).length).toBe(m.fights.length);
    // Someone else meets Ann's record and loses to it.
    const other = newMatch("m9", 3, 0);
    other.ghosts = [{ id: annRow.__id, key: hashText("ann"), name: "Ann", rating: 1000, ban: String(annRow.ban), champs: annRow.champs as string[], sets: [] }];
    join(other, "zed", "Zed");
    playOut(other, 0);
    await accounts.settle(other);
    await accounts.settle(other);
    const ann = await accounts.profile("ann");
    expect(ann.recPlays).toBe(1);
    const annSeat = other.players.find((p) => p.rec)!;
    expect(ann.recWins).toBe(other.winner === annSeat.team ? 1 : 0);
    // Rating of the record's owner does not move.
    expect(ann.rating).toBe(START_RATING + 30);
  });

  it("runs an expedition: a win moves on a stage, three losses end the run", async () => {
    const store = new MemoryStore();
    const accounts = new AccountService(store, () => 1);
    expect((await accounts.startExpedition("ann")).stage).toBe(1);
    const stage = (id: string, n: number, win: boolean) => {
      const m = newMatch(id, 7, 0, "expedition", n);
      join(m, "ann", "Ann");
      playOut(m, 0);
      const team = player(m, "ann")!.team;
      m.winner = win ? team : team === 0 ? 1 : 0;
      for (const p of m.players) p.place = p.team === m.winner ? 1 : 2;
      return m;
    };
    await accounts.settle(stage("s1", 1, true));
    // A stage won pays base + per stage; a stage lost pays nothing.
    expect((await accounts.profile("ann")).gold).toBe(GOLD_STAGE_BASE + GOLD_STAGE_STEP);
    let run = (await accounts.profile("ann")).expedition;
    expect(run).toEqual({ stage: 2, lives: EXPEDITION_LIVES, best: 1 });
    // A stage played again that is not the run's stage moves nothing.
    await accounts.settle(stage("s1b", 1, true));
    expect((await accounts.profile("ann")).expedition.stage).toBe(2);
    for (let i = 0; i < EXPEDITION_LIVES; i++) await accounts.settle(stage(`l${i}`, 2, false));
    run = (await accounts.profile("ann")).expedition;
    expect(run).toEqual({ stage: 0, lives: 0, best: 1 });
    // The replayed stage paid nothing.
    expect((await accounts.profile("ann")).gold).toBe(GOLD_STAGE_BASE + GOLD_STAGE_STEP);
    expect((await accounts.expeditionLadder("ann"))[0]).toMatchObject({ best: 1, mine: true });
    // Expedition matches do not move the rank points.
    expect((await accounts.profile("ann")).rating).toBe(START_RATING);
    // A new run starts over at stage one.
    expect(await accounts.startExpedition("ann")).toEqual({ stage: 1, lives: EXPEDITION_LIVES, best: 1 });
  });

  it("a surrendered coach leaves no record", async () => {
    const store = new MemoryStore();
    const accounts = new AccountService(store, () => 1);
    const m = newMatch("q", 11, 0);
    join(m, "ann", "Ann");
    advance(m, 20_000);
    forfeit(m, "ann");
    advance(m, 20_001);
    await accounts.settle(m);
    expect(store.collections[RECORDS] ?? []).toEqual([]);
  });
});

describe("champion levels to 10 and stars", () => {
  it("a level 10 three-star champion is raised by its level and stars, and its skills by its stars", () => {
    const base = champPiece("ogre_bomber", []);
    const top = champPiece("ogre_bomber", [], "none", 1, 10, 3);
    expect((top.boost ?? 1) / (base.boost ?? 1)).toBeCloseTo(levelLift(10) * starLift(3), 2);
    expect(top.skill).toBeCloseTo(starSkill(3), 5);
  });

  it("a borrowed champion fights at level 1 with no stars", () => {
    const m = newMatch("st", 3, 0);
    join(m, "me", "Me", STARTER_CHAMPIONS, { valkyrie: 8 }, { valkyrie: 2 });
    const me = player(m, "me")!;
    expect(champLevel(me, "valkyrie")).toBe(1);
    expect(champStars(me, "valkyrie")).toBe(0);
  });

  it("a coach's levels and stars reach the board", () => {
    const m = newMatch("st2", 3, 0);
    join(m, "me", "Me", STARTER_CHAMPIONS, { ogre_bomber: 8 }, { ogre_bomber: 2 });
    const me = player(m, "me")!;
    me.champs = ["ogre_bomber"];
    me.gear = [[]];
    const piece = teamBoard(m, me.team).find((q) => q?.id === "ogre_bomber");
    const want = champPiece("ogre_bomber", [], "none", teamPower(m, me.team), 8, 2);
    expect(piece?.boost).toBeCloseTo(want.boost ?? 0, 3);
    expect(piece?.skill).toBeCloseTo(starSkill(2), 5);
  });

  it("a recorded coach brings its levels and stars into the seat it fills", () => {
    const row = { __id: "r9", key: hashText("other"), name: "Rec", rating: 1000, ban: "valkyrie", champs: ["wing_knight", "verdandi"], sets: [], levels: { wing_knight: 8 }, stars: { wing_knight: 2 } };
    const ghost = ghostOf(row)!;
    expect(ghost.stars).toEqual({ wing_knight: 2 });
    const m = newMatch("g9", 5, 0);
    m.ghosts = [ghost];
    join(m, "me", "Me", STARTER_CHAMPIONS);
    advance(m, 20_000);
    const rec = m.players.find((p) => p.rec?.id === "r9")!;
    expect(champLevel(rec, "wing_knight")).toBe(8);
    expect(champStars(rec, "wing_knight")).toBe(2);
  });

  it("keeps only stars from 1 to 3 of champions", () => {
    expect(cleanStars({ ogre_bomber: 5, nope: 2, ogre_chief: 0 })).toEqual({ ogre_bomber: 3 });
    expect(cleanStars("x")).toBeUndefined();
  });

  it("a fighter keeps a boost above 5 (a grown cheap champion, a late expedition enemy)", () => {
    const strong = new Battle([{ id: "ogre_bomber", star: 1, boost: 6 }], [null], 1).fighters[0];
    const half = new Battle([{ id: "ogre_bomber", star: 1, boost: 3 }], [null], 1).fighters[0];
    expect(strong.maxHp / half.maxHp).toBeCloseTo(2, 1);
  });
});
