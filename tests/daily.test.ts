import { describe, expect, it } from "vitest";
import {
  ATTENDANCE, attendanceOf, bumpMission, MISSION_DEFS, MISSION_KEYS, missionsOf, MISSIONS_PER_DAY, rerollMission,
} from "../src/game/rules/daily";

describe("daily missions", () => {
  it("rolls three different missions, the same for the same account and day", () => {
    const a = missionsOf(undefined, 0, 100, "ann");
    expect(a).toHaveLength(MISSIONS_PER_DAY);
    expect(new Set(a.map((m) => m.key)).size).toBe(MISSIONS_PER_DAY);
    for (const m of a) expect(MISSION_KEYS).toContain(m.key);
    expect(missionsOf(undefined, 0, 100, "ann")).toEqual(a);
    expect(a.every((m) => m.n === 0 && !m.claimed)).toBe(true);
  });

  it("not every day and account gets the same three", () => {
    const seen = new Set<string>();
    for (let day = 1; day < 30; day++) seen.add(missionsOf(undefined, 0, day, "ann").map((m) => m.key).sort().join());
    expect(seen.size).toBeGreaterThan(3);
  });

  it("keeps today's stored progress, and rolls afresh on a new day", () => {
    const today = missionsOf(undefined, 0, 100, "ann");
    today[0].n = 1;
    expect(missionsOf(today, 100, 100, "ann")[0].n).toBe(1);
    expect(missionsOf(today, 100, 101, "ann").every((m) => m.n === 0)).toBe(true);
  });

  it("reads junk as a fresh roll", () => {
    expect(missionsOf([{ key: "nope", n: 3 }], 100, 100, "ann")).toEqual(missionsOf(undefined, 0, 100, "ann"));
    expect(missionsOf("x", 100, 100, "ann")).toEqual(missionsOf(undefined, 0, 100, "ann"));
  });

  it("counts progress toward a mission up to its target, and only that mission", () => {
    const list = missionsOf(undefined, 0, 100, "ann");
    const key = list[0].key;
    const after = bumpMission(list, key, 99);
    expect(after[0].n).toBe(MISSION_DEFS[key].target);
    expect(after[1].n).toBe(0);
    expect(list[0].n).toBe(0);
  });

  it("does not count a claimed mission", () => {
    const list = missionsOf(undefined, 0, 100, "ann");
    list[0].claimed = true;
    expect(bumpMission(list, list[0].key, 1)[0].n).toBe(0);
  });

  it("rerolls an unclaimed mission into one not already on the list, from zero", () => {
    const list = missionsOf(undefined, 0, 100, "ann");
    list[1].n = 1;
    const after = rerollMission(list, 1, 7)!;
    expect(after[1].key).not.toBe(list[1].key);
    expect(list.map((m) => m.key)).not.toContain(after[1].key);
    expect(after[1].n).toBe(0);
    expect(after[0]).toEqual(list[0]);
  });

  it("will not reroll a claimed mission or a bad index", () => {
    const list = missionsOf(undefined, 0, 100, "ann");
    list[0].claimed = true;
    expect(rerollMission(list, 0, 7)).toBeNull();
    expect(rerollMission(list, 5, 7)).toBeNull();
    expect(rerollMission(list, -1, 7)).toBeNull();
  });
});

describe("attendance", () => {
  it("has seven days, crystals on the seventh", () => {
    expect(ATTENDANCE).toHaveLength(7);
    expect(ATTENDANCE[6]).toEqual({ crystals: 50 });
  });

  it("is ready once a day, and steps through the seven days by days claimed", () => {
    expect(attendanceOf(0, 0, 100)).toEqual({ step: 0, ready: true });
    expect(attendanceOf(100, 1, 100)).toEqual({ step: 1, ready: false });
    expect(attendanceOf(100, 1, 105)).toEqual({ step: 1, ready: true });
    expect(attendanceOf(100, 7, 101)).toEqual({ step: 0, ready: true });
  });
});
