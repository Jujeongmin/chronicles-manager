import { describe, expect, it } from "vitest";
import {
  adVerdict, addFreeChest, chestOdds, FREE_CHEST_MS, freeChests, kstDay, LEVEL_MAX, LEVEL_STEP_HIGH, STAR_SKILL, STAR_STAT, levelCost, levelLift, PREMIUM_PITY, rollChest, starLift, starSkill, takeFreeChest,
} from "../src/game/rules/economy";
import { CHAMPIONS } from "../src/game/rules/match";

const total = (shards: Record<string, number>) => Object.values(shards).reduce((a, b) => a + b, 0);

describe("economy: levels and stars", () => {
  it("lifts 6% a level to 5, then LEVEL_STEP_HIGH a level to 10", () => {
    expect(LEVEL_MAX).toBe(10);
    expect(levelLift(1)).toBe(1);
    expect(levelLift(5)).toBeCloseTo(1.24, 5);
    expect(levelLift(10)).toBeCloseTo(1.24 + 5 * LEVEL_STEP_HIGH, 5);
    expect(levelLift(11)).toBeCloseTo(levelLift(10), 5);
    expect(levelLift(0)).toBe(1);
  });

  it("prices the next level in gold, and from level 5 in shards too", () => {
    expect(levelCost(1)).toEqual({ gold: 100, shards: 0 });
    expect(levelCost(4)).toEqual({ gold: 400, shards: 0 });
    expect(levelCost(5)).toEqual({ gold: 600, shards: 5 });
    expect(levelCost(9)).toEqual({ gold: 1600, shards: 30 });
    expect(levelCost(10)).toEqual({ gold: 0, shards: 0 });
  });

  it("stars add STAR_STAT stats and STAR_SKILL skill power each", () => {
    expect(starLift(3)).toBeCloseTo(1 + 3 * STAR_STAT, 5);
    expect(starSkill(3)).toBeCloseTo(1 + 3 * STAR_SKILL, 5);
    expect(starLift(0)).toBe(1);
  });
});

describe("economy: chests", () => {
  it("rolls the same chest from the same seed", () => {
    expect(rollChest("free", 42, "ogre_bomber", [], 0, CHAMPIONS)).toEqual(rollChest("free", 42, "ogre_bomber", [], 0, CHAMPIONS));
  });

  it("a free chest pays 30-60 gold and 3-5 shards", () => {
    for (let seed = 1; seed < 200; seed++) {
      const { roll } = rollChest("free", seed, "", [], 0, CHAMPIONS);
      expect(roll.gold).toBeGreaterThanOrEqual(30);
      expect(roll.gold).toBeLessThanOrEqual(60);
      expect(total(roll.shards)).toBeGreaterThanOrEqual(3);
      expect(total(roll.shards)).toBeLessThanOrEqual(5);
    }
  });

  it("sends about 70% of the shards to the target champion", () => {
    let mine = 0;
    let all = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const { roll } = rollChest("normal", seed, "ogre_bomber", [], 0, CHAMPIONS.filter((id) => id !== "ogre_bomber"));
      mine += roll.shards.ogre_bomber ?? 0;
      all += total(roll.shards);
    }
    expect(mine / all).toBeGreaterThan(0.65);
    expect(mine / all).toBeLessThan(0.75);
  });

  it("a premium chest unlocks an unowned champion at the pity count", () => {
    const { roll, pity } = rollChest("premium", 3, "", ["valkyrie"], PREMIUM_PITY - 1, CHAMPIONS);
    expect(roll.unlocked).toBe("valkyrie");
    expect(pity).toBe(0);
  });

  it("with nothing left to unlock, the pity count stays", () => {
    const { roll, pity } = rollChest("premium", 3, "", [], PREMIUM_PITY - 1, CHAMPIONS);
    expect(roll.unlocked).toBeUndefined();
    expect(pity).toBe(PREMIUM_PITY - 1);
  });

  it("lists odds between 0 and 1, with the 5% unlock for premium", () => {
    const odds = chestOdds("premium");
    for (const o of odds) {
      expect(o.chance).toBeGreaterThanOrEqual(0);
      expect(o.chance).toBeLessThanOrEqual(1);
    }
    expect(odds.some((o) => o.key === "unlock" && o.chance === 0.05)).toBe(true);
  });
});

describe("economy: free chests and days", () => {
  it("a new account has one free chest, a second after 4 hours, never more than two", () => {
    expect(freeChests(1, 0, 0).ready).toBe(1);
    expect(freeChests(1, 0, FREE_CHEST_MS).ready).toBe(2);
    expect(freeChests(1, 0, 3 * FREE_CHEST_MS).ready).toBe(2);
  });

  it("taking a chest from a full bank restarts the timer", () => {
    const now = 10 * FREE_CHEST_MS;
    const after = takeFreeChest(1, 0, now);
    expect(after).not.toBeNull();
    expect(freeChests(after!.bank, after!.from, now).ready).toBe(1);
    expect(freeChests(after!.bank, after!.from, now + FREE_CHEST_MS - 1).ready).toBe(1);
    expect(freeChests(after!.bank, after!.from, now + FREE_CHEST_MS).ready).toBe(2);
  });

  it("taking keeps the time already waited toward the next chest", () => {
    const after = takeFreeChest(1, 0, FREE_CHEST_MS / 2);
    expect(freeChests(after!.bank, after!.from, FREE_CHEST_MS).ready).toBe(1);
  });

  it("no chest to take, or no room to add one, answers null", () => {
    const empty = takeFreeChest(1, 0, 0)!;
    expect(takeFreeChest(empty.bank, empty.from, 1)).toBeNull();
    expect(addFreeChest(1, 0, FREE_CHEST_MS)).toBeNull();
    const added = addFreeChest(empty.bank, empty.from, 1)!;
    expect(freeChests(added.bank, added.from, 1).ready).toBe(1);
  });

  it("the day turns at midnight in Korea", () => {
    expect(kstDay(Date.UTC(2026, 0, 1, 14, 59))).not.toBe(kstDay(Date.UTC(2026, 0, 1, 15, 0)));
    expect(kstDay(Date.UTC(2026, 0, 1, 15, 0))).toBe(kstDay(Date.UTC(2026, 0, 2, 14, 59)));
  });
});

describe("economy: the ad verifier's answer", () => {
  it("pays a verified ad and refuses a dismissed or failed one", () => {
    expect(adVerdict(200, "verified")).toBe(true);
    expect(adVerdict(200, "dismissed")).toBe(false);
    expect(adVerdict(200, "failed")).toBe(false);
  });

  it("refuses a request id the verifier does not know (4xx)", () => {
    expect(adVerdict(404, undefined)).toBe(false);
    expect(adVerdict(400, undefined)).toBe(false);
  });

  it("waits on a pending ad and falls back to the daily caps when the verifier is down", () => {
    expect(adVerdict(202, undefined)).toBe("pending");
    expect(adVerdict(200, "pending")).toBe("pending");
    expect(adVerdict(500, undefined)).toBeNull();
    expect(adVerdict(503, undefined)).toBeNull();
  });
});
