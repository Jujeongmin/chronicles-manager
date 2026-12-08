import { describe, expect, it } from "vitest";
import { FUNNEL_STEPS, funnelMark } from "../src/game/rules/funnel";
import { kstDay } from "../src/game/rules/economy";
import { MemoryStore } from "../src/game/rules/memoryStore";
import { AccountService } from "../src/game/rules/service";

const DAY = 86_400_000;

describe("funnel steps (pure)", () => {
  it("counts each step once per account", () => {
    const a = funnelMark(undefined, -1, 100, "open");
    expect(a.count).toEqual(["open"]);
    expect(a.firstDay).toBe(100);
    const b = funnelMark(a.flags, a.firstDay, 100, "open");
    expect(b.count).toEqual([]);
  });

  it("an open on a later day counts one return", () => {
    const a = funnelMark(undefined, -1, 100, "open");
    const b = funnelMark(a.flags, a.firstDay, 101, "open");
    expect(b.count).toEqual(["return"]);
    expect(funnelMark(b.flags, b.firstDay, 105, "open").count).toEqual([]);
  });

  it("a second match end counts end2", () => {
    const a = funnelMark(undefined, 100, 100, "end");
    expect(a.count).toEqual(["end"]);
    expect(funnelMark(a.flags, 100, 100, "end").count).toEqual(["end2"]);
  });

  it("ignores unknown steps and junk flags", () => {
    expect(funnelMark(undefined, -1, 100, "hack" as never).count).toEqual([]);
    expect(funnelMark("junk", -1, 100, "title").count).toEqual(["title"]);
    expect(FUNNEL_STEPS).toContain("battle");
  });
});

describe("funnel tallies", () => {
  it("adds counts per Korean day, readable as aggregates only", async () => {
    const store = new MemoryStore();
    const clock = { now: 10 * DAY };
    const accounts = new AccountService(store, () => clock.now);
    await accounts.mark("ann", "open");
    await accounts.mark("bob", "open");
    await accounts.mark("ann", "open");
    await accounts.mark("ann", "title");
    clock.now += DAY;
    await accounts.mark("ann", "open");
    const stats = await accounts.funnelStats(7);
    expect(stats).toEqual([
      { day: kstDay(clock.now), counts: { return: 1 } },
      { day: kstDay(clock.now - DAY), counts: { open: 2, title: 1 } },
    ]);
    expect(JSON.stringify(stats)).not.toContain("ann");
  });
});

describe("funnel rows", () => {
  it("sums two rows of the same day", async () => {
    const store = new MemoryStore();
    const accounts = new AccountService(store, () => 10 * DAY);
    const day = kstDay(10 * DAY);
    await store.add("funnel", { key: `d${day}`, day, open: 2 });
    await store.add("funnel", { key: `d${day}`, day, open: 1, title: 1 });
    expect(await accounts.funnelStats(7)).toEqual([{ day, counts: { open: 3, title: 1 } }]);
  });
});
