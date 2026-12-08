import { describe, expect, it } from "vitest";
import { ATTENDANCE, MISSION_REWARD, type Mission } from "../src/game/rules/daily";
import { kstDay } from "../src/game/rules/economy";
import { join, newMatch, player, STARTER_CHAMPIONS, type MatchState } from "../src/game/rules/match";
import { MemoryStore } from "../src/game/rules/memoryStore";
import { AccountService } from "../src/game/rules/service";

const DAY = 86_400_000;

function setup(start = 10 * DAY) {
  const store = new MemoryStore();
  const clock = { now: start };
  const accounts = new AccountService(store, () => clock.now);
  return { store, clock, accounts };
}

// Today's missions for "ann", fixed.
async function give(store: MemoryStore, now: number, keys: Mission["key"][], n = 0) {
  await store.setUser("ann", { missionDay: kstDay(now), missions: keys.map((key) => ({ key, n, claimed: false })) });
}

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

describe("daily missions on the account", () => {
  it("a profile shows today's three missions and the attendance step", async () => {
    const { accounts } = setup();
    const p = await accounts.profile("ann");
    expect(p.missions).toHaveLength(3);
    expect(p.attendance).toEqual({ step: 0, ready: true });
  });

  it("a ranked win counts toward play, win and any-match missions", async () => {
    const { store, clock, accounts } = setup();
    await give(store, clock.now, ["rankedPlay", "rankedWin", "playAny"]);
    await accounts.settle(over("m1", "ranked", true));
    const p = await accounts.profile("ann");
    expect(p.missions.map((m) => m.n)).toEqual([1, 1, 1]);
  });

  it("an expedition stage won counts toward stages cleared; a loss does not", async () => {
    const { store, clock, accounts } = setup();
    await give(store, clock.now, ["expClear", "playAny", "rankedPlay"]);
    await accounts.startExpedition("ann");
    await accounts.settle(over("x1", "expedition", true, 1));
    await accounts.settle(over("x2", "expedition", false, 2));
    const p = await accounts.profile("ann");
    expect(p.missions.map((m) => m.n)).toEqual([1, 2, 0]);
  });

  it("opening chests and growing a champion count", async () => {
    const { store, clock, accounts } = setup();
    await give(store, clock.now, ["chestOpen", "grow", "rankedWin"]);
    await store.setUser("ann", { gold: 10_000 });
    await accounts.openChest("ann", "normal", false, 5);
    await accounts.upgrade("ann", STARTER_CHAMPIONS[0]);
    const p = await accounts.profile("ann");
    expect(p.missions.map((m) => m.n)).toEqual([1, 1, 0]);
  });

  it("pays a finished mission once", async () => {
    const { store, clock, accounts } = setup();
    await give(store, clock.now, ["rankedWin", "grow", "chestOpen"]);
    await expect(accounts.claimMission("ann", 0)).rejects.toThrow("missionNotDone");
    await accounts.settle(over("m1", "ranked", true));
    const before = await accounts.profile("ann");
    const p = await accounts.claimMission("ann", 0);
    expect(p.gold).toBe(before.gold + MISSION_REWARD.gold);
    expect(p.crystals).toBe(before.crystals + MISSION_REWARD.crystals);
    expect(p.missions[0].claimed).toBe(true);
    await expect(accounts.claimMission("ann", 0)).rejects.toThrow("missionClaimed");
    await expect(accounts.claimMission("ann", 7)).rejects.toThrow("badAction");
  });

  it("progress from yesterday does not carry into a new day", async () => {
    const { store, clock, accounts } = setup();
    await give(store, clock.now, ["rankedWin", "grow", "chestOpen"], 1);
    clock.now += DAY;
    expect((await accounts.profile("ann")).missions.every((m) => m.n === 0)).toBe(true);
  });

  it("a rewarded ad swaps one unclaimed mission, once a day", async () => {
    const { store, clock, accounts } = setup();
    await give(store, clock.now, ["rankedWin", "grow", "chestOpen"]);
    const p = await accounts.claimAd("ann", "missionReroll", 1, "r1");
    expect(p.missions[1].key).not.toBe("grow");
    expect(["rankedWin", "chestOpen"]).not.toContain(p.missions[1].key);
    expect(p.adsLeft.missionReroll).toBe(0);
    await expect(accounts.claimAd("ann", "missionReroll", 0, "r2")).rejects.toThrow("adLimit");
  });
});

describe("attendance", () => {
  it("pays each day's reward once a day, through the seven days", async () => {
    const { clock, accounts } = setup();
    const p1 = await accounts.claimAttendance("ann", 1);
    expect(p1.profile.gold).toBe(ATTENDANCE[0].gold);
    expect(p1.profile.attendance).toEqual({ step: 1, ready: false });
    await expect(accounts.claimAttendance("ann", 2)).rejects.toThrow("attendanceTaken");

    clock.now += DAY;
    const p2 = await accounts.claimAttendance("ann", 3);
    expect(p2.rolls).toHaveLength(1);
    expect(Object.values(p2.profile.shards).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);

    for (let i = 2; i < 6; i++) {
      clock.now += DAY;
      await accounts.claimAttendance("ann", 10 + i);
    }
    clock.now += DAY;
    const p7 = await accounts.claimAttendance("ann", 20);
    expect(p7.profile.crystals).toBe(ATTENDANCE[6].crystals);
    expect(p7.profile.attendance.step).toBe(0);
  });

  it("days need not be in a row", async () => {
    const { clock, accounts } = setup();
    await accounts.claimAttendance("ann", 1);
    clock.now += 5 * DAY;
    expect((await accounts.profile("ann")).attendance).toEqual({ step: 1, ready: true });
  });
});
