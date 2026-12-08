import { describe, expect, it } from "vitest";
import { AD_DAILY, FREE_CHEST_MS, PREMIUM_PITY } from "../src/game/rules/economy";
import { EXPEDITION_LIVES, join, newMatch, player, STARTER_CHAMPIONS, type MatchState } from "../src/game/rules/match";
import { MemoryStore } from "../src/game/rules/memoryStore";
import { AccountService } from "../src/game/rules/service";

function setup(start = 1) {
  const store = new MemoryStore();
  const clock = { now: start };
  const accounts = new AccountService(store, () => clock.now);
  return { store, clock, accounts };
}

// A finished match with "ann" on the given side of it.
function over(id: string, mode: "ranked" | "expedition", win: boolean, stage = 1): MatchState {
  const m = mode === "ranked" ? newMatch(id, 11, 0) : newMatch(id, 7, 0, "expedition", stage);
  join(m, "ann", "Ann", STARTER_CHAMPIONS);
  if (mode === "ranked") {
    join(m, "x", "X");
    join(m, "bob", "Bob");
    join(m, "y", "Y");
  }
  const team = player(m, "ann")!.team;
  m.phase = "over";
  m.winner = win ? team : team === 0 ? 1 : 0;
  for (const p of m.players) p.place = p.team === m.winner ? 1 : 2;
  return m;
}

describe("growth: levels to 10, stars, shard target", () => {
  it("levels from 5 cost shards too", async () => {
    const { store, accounts } = setup();
    await store.setUser("ann", { gold: 600, levels: { ogre_bomber: 5 }, shards: { ogre_bomber: 4 } });
    await expect(accounts.upgrade("ann", "ogre_bomber")).rejects.toThrow("noShards");
    await store.setUser("ann", { shards: { ogre_bomber: 5 } });
    const p = await accounts.upgrade("ann", "ogre_bomber");
    expect(p.levels.ogre_bomber).toBe(6);
    expect(p.gold).toBe(0);
    expect(p.shards.ogre_bomber ?? 0).toBe(0);
  });

  it("stops at level 10", async () => {
    const { store, accounts } = setup();
    await store.setUser("ann", { gold: 99999, levels: { ogre_bomber: 10 }, shards: { ogre_bomber: 999 } });
    await expect(accounts.upgrade("ann", "ogre_bomber")).rejects.toThrow("maxLevel");
  });

  it("awakens an owned champion with shards, up to three stars", async () => {
    const { store, accounts } = setup();
    await store.setUser("ann", { shards: { ogre_bomber: 20 + 40 + 80, valkyrie: 50 } });
    expect((await accounts.awaken("ann", "ogre_bomber")).stars.ogre_bomber).toBe(1);
    await accounts.awaken("ann", "ogre_bomber");
    const p = await accounts.awaken("ann", "ogre_bomber");
    expect(p.stars.ogre_bomber).toBe(3);
    expect(p.shards.ogre_bomber ?? 0).toBe(0);
    await expect(accounts.awaken("ann", "ogre_bomber")).rejects.toThrow("maxStars");
    await expect(accounts.awaken("ann", "valkyrie")).rejects.toThrow("notOwned");
    await store.setUser("ann", { shards: { ogre_chief: 19 } });
    await expect(accounts.awaken("ann", "ogre_chief")).rejects.toThrow("noShards");
  });

  it("aims shards at a champion, or at none", async () => {
    const { accounts } = setup();
    await expect(accounts.setShardTarget("ann", "nope")).rejects.toThrow("badAction");
    expect((await accounts.setShardTarget("ann", "valkyrie")).shardTarget).toBe("valkyrie");
    expect((await accounts.setShardTarget("ann", "")).shardTarget).toBe("");
  });

  it("reads old or broken account data as empty", async () => {
    const { store, accounts } = setup();
    await store.setUser("old", { crystals: "x", shards: [1], stars: { ogre_bomber: -2 }, pity: -5, shardTarget: 3 });
    const p = await accounts.profile("old");
    expect(p.crystals).toBe(0);
    expect(p.shards).toEqual({});
    expect(p.stars).toEqual({});
    expect(p.pity).toBe(0);
    expect(p.shardTarget).toBe("");
    expect(p.freeChest.ready).toBe(1);
    expect(p.adsLeft).toEqual(AD_DAILY);
  });
});

describe("chests", () => {
  it("opens a premium bundle of eleven for 1000 crystals", async () => {
    const { store, accounts } = setup();
    await store.setUser("ann", { crystals: 1000 });
    const { profile, rolls } = await accounts.openChest("ann", "premium", true, 5);
    expect(rolls.length).toBe(11);
    expect(profile.crystals).toBe(0);
  });

  it("refuses a chest the account cannot pay, changing nothing", async () => {
    const { store, accounts } = setup();
    await store.setUser("ann", { crystals: 99, gold: 499 });
    await expect(accounts.openChest("ann", "premium", false, 5)).rejects.toThrow("noCrystals");
    await expect(accounts.openChest("ann", "normal", false, 5)).rejects.toThrow("noGold");
    await expect(accounts.openChest("ann", "gold", false, 5)).rejects.toThrow("badAction");
    const p = await accounts.profile("ann");
    expect(p.crystals).toBe(99);
    expect(p.gold).toBe(499);
    expect(p.shards).toEqual({});
  });

  it("rolls the same for the same seed, and pays the gold and shards it rolled", async () => {
    const { store, accounts } = setup();
    await store.setUser("ann", { gold: 500 });
    await store.setUser("bob", { gold: 500 });
    const a = await accounts.openChest("ann", "normal", false, 9);
    const b = await accounts.openChest("bob", "normal", false, 9);
    expect(a.rolls).toEqual(b.rolls);
    expect(a.profile.gold).toBe(a.rolls[0].gold);
    const got = Object.values(a.profile.shards).reduce((x, y) => x + y, 0);
    const rolled = Object.values(a.rolls[0].shards).reduce((x, y) => x + y, 0);
    // Shards of an unowned champion past 30 would unlock it; a single normal chest never gets there.
    expect(got).toBe(rolled);
  });

  it("a premium chest at the pity count unlocks a champion not owned", async () => {
    const { store, accounts } = setup();
    await store.setUser("ann", { crystals: 100, pity: PREMIUM_PITY - 1 });
    const { profile, rolls } = await accounts.openChest("ann", "premium", false, 3);
    expect(rolls[0].unlocked).toBeDefined();
    expect(profile.owned).toContain(rolls[0].unlocked);
    expect(profile.pity).toBe(0);
  });

  it("thirty shards of a champion not owned unlock it, the rest stays; an owned one keeps them all", async () => {
    const { store, accounts } = setup();
    await store.setUser("ann", { crystals: 100, shards: { valkyrie: 29, ogre_bomber: 35 }, shardTarget: "valkyrie" });
    const { profile } = await accounts.openChest("ann", "premium", false, 3);
    expect(profile.owned).toContain("valkyrie");
    expect(profile.shards.valkyrie ?? 0).toBeLessThan(30);
    expect(profile.shards.ogre_bomber ?? 0).toBeGreaterThanOrEqual(35);
  });

  it("a free chest is there at once, then none until it grows back", async () => {
    const { clock, accounts } = setup();
    await accounts.openChest("ann", "free", false, 1);
    await expect(accounts.openChest("ann", "free", false, 2)).rejects.toThrow("noChest");
    clock.now += FREE_CHEST_MS;
    await accounts.openChest("ann", "free", false, 3);
  });
});

describe("rewarded ads", () => {
  it("doubles a match's gold once", async () => {
    const { accounts } = setup();
    await accounts.settle(over("m1", "ranked", true));
    const before = (await accounts.profile("ann")).gold;
    const p = await accounts.claimAd("ann", "gold2x", "m1", "req-1");
    expect(p.gold).toBe(before * 2);
    await expect(accounts.claimAd("ann", "gold2x", "m1", "req-2")).rejects.toThrow("badAction");
    await expect(accounts.claimAd("ann", "gold2x", "m0", "req-3")).rejects.toThrow("badAction");
    await expect(accounts.claimAd("ann", "chestSkip", "", "req-1")).rejects.toThrow("adUsed");
    expect((await accounts.lastResult("ann", "m1"))?.adDoubled).toBe(true);
  });

  it("counts the daily limit by the day in Korea", async () => {
    // 23:59 in Korea.
    const { clock, accounts } = setup(Date.UTC(2026, 0, 1, 14, 59));
    // Empty the free chests first, so each skip has room.
    await accounts.openChest("ann", "free", false, 1);
    await accounts.openChest("ann", "free", false, 2);
    for (let i = 0; i < AD_DAILY.chestSkip; i++) {
      await accounts.claimAd("ann", "chestSkip", "", `skip-${i}`);
      await accounts.openChest("ann", "free", false, 100 + i);
    }
    await expect(accounts.claimAd("ann", "chestSkip", "", "skip-x")).rejects.toThrow("adLimit");
    expect((await accounts.profile("ann")).adsLeft.chestSkip).toBe(0);
    clock.now += 60_000;
    await accounts.claimAd("ann", "chestSkip", "", "skip-y");
  });

  it("a chest skip needs room for a chest", async () => {
    const { clock, accounts } = setup();
    clock.now += FREE_CHEST_MS;
    await expect(accounts.claimAd("ann", "chestSkip", "", "r1")).rejects.toThrow("chestFull");
  });

  it("gives back the expedition run lost, once per run", async () => {
    const { accounts } = setup();
    await accounts.startExpedition("ann");
    await accounts.settle(over("w1", "expedition", true, 1));
    for (let i = 0; i < EXPEDITION_LIVES; i++) await accounts.settle(over(`l${i}`, "expedition", false, 2));
    expect((await accounts.profile("ann")).expedition.stage).toBe(0);
    const p = await accounts.claimAd("ann", "expLife", "", "e1");
    expect(p.expedition).toMatchObject({ stage: 2, lives: 1 });
    await expect(accounts.claimAd("ann", "expLife", "", "e2")).rejects.toThrow("badAction");
    // A new run may be saved again.
    await accounts.settle(over("l9", "expedition", false, 2));
    await accounts.startExpedition("ann");
    const again = await accounts.claimAd("ann", "expLife", "", "e3");
    expect(again.expedition.lives).toBe(EXPEDITION_LIVES + 1);
  });

  it("refuses an ad the verifier says was not watched", async () => {
    const store = new MemoryStore();
    const accounts = new AccountService(store, () => 1, async (id) => id === "good");
    await accounts.settle(over("m1", "ranked", true));
    await expect(accounts.claimAd("ann", "gold2x", "m1", "bad")).rejects.toThrow("adNotVerified");
    await accounts.claimAd("ann", "gold2x", "m1", "good");
  });

  it("refuses a bad request id or kind", async () => {
    const { accounts } = setup();
    await expect(accounts.claimAd("ann", "gold2x", "m1", "")).rejects.toThrow("badAction");
    await expect(accounts.claimAd("ann", "free", "m1", "r")).rejects.toThrow("badAction");
  });
});

describe("VX Shop purchases", () => {
  it("pays a purchase once, however often it arrives", async () => {
    const { accounts } = setup();
    await accounts.grantPurchase("ann", "crystal_s", "p1");
    const p = await accounts.grantPurchase("ann", "crystal_s", "p1");
    expect(p.crystals).toBe(100);
  });

  it("pays each unit of a purchase of several", async () => {
    const { accounts } = setup();
    expect((await accounts.grantPurchase("ann", "crystal_s", "p9", 3)).crystals).toBe(300);
    expect((await accounts.grantPurchase("bob", "crystal_s", "p10", -4)).crystals).toBe(100);
  });

  it("keeps a note of a product it does not know, and pays nothing", async () => {
    const { store, accounts } = setup();
    const p = await accounts.grantPurchase("ann", "bogus", "p2");
    expect(p.crystals).toBe(0);
    expect((await store.getUser("ann")).unknownPurchases).toHaveLength(1);
  });

  it("the first pack pays crystals and three premium chests; bought again, only the crystals", async () => {
    const { accounts } = setup();
    const p = await accounts.grantPurchase("ann", "first_pack", "p3");
    expect(p.crystals).toBe(300);
    expect(p.firstPack).toBe(true);
    expect(Object.values(p.shards).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(60);
    const again = await accounts.grantPurchase("ann", "first_pack", "p4");
    expect(again.crystals).toBe(600);
  });
});

// A store whose setUser merges nested maps key by key, as some backends do: a key left out of a
// written map keeps its old value there.
class DeepMergeStore extends MemoryStore {
  override async setUser(account: string, patch: Record<string, unknown>): Promise<void> {
    const old = this.users[account] ?? {};
    const next: Record<string, unknown> = { ...old };
    for (const [k, v] of Object.entries(JSON.parse(JSON.stringify(patch)) as Record<string, unknown>)) {
      const was = old[k];
      next[k] = v && typeof v === "object" && !Array.isArray(v) && was && typeof was === "object" && !Array.isArray(was) ? { ...was, ...v } : v;
    }
    this.users[account] = next;
  }
}

describe("spent shards stay spent on a store that merges nested maps", () => {
  it("level up", async () => {
    const store = new DeepMergeStore();
    const accounts = new AccountService(store, () => 1);
    await store.setUser("ann", { gold: 600, levels: { ogre_bomber: 5 }, shards: { ogre_bomber: 5 } });
    await accounts.upgrade("ann", "ogre_bomber");
    expect((await accounts.profile("ann")).shards.ogre_bomber ?? 0).toBe(0);
  });

  it("awaken", async () => {
    const store = new DeepMergeStore();
    const accounts = new AccountService(store, () => 1);
    await store.setUser("ann", { shards: { ogre_bomber: 20 } });
    await accounts.awaken("ann", "ogre_bomber");
    expect((await accounts.profile("ann")).shards.ogre_bomber ?? 0).toBe(0);
  });
});
