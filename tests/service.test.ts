import { describe, expect, it } from "vitest";
import { advance, forfeit, join, newMatch, type MatchState } from "../src/game/rules/match";
import { MemoryStore } from "../src/game/rules/memoryStore";
import { AccountService, START_RATING } from "../src/game/rules/service";

// A match two people played and gave up on, which leaves both with a loss to be paid.
function lostMatch(id: string): MatchState {
  const m = newMatch(id, 7, 0);
  join(m, "ann", "Ann");
  join(m, "bob", "Bob");
  advance(m, 20_000);
  forfeit(m, "ann");
  forfeit(m, "bob");
  advance(m, 21_000);
  expect(m.phase).toBe("over");
  return m;
}

describe("accounts", () => {
  it("pays a match once, even when it is settled again after later matches", async () => {
    const store = new MemoryStore();
    const accounts = new AccountService(store, () => 1);
    const first = lostMatch("first");
    await accounts.settle(first);
    await accounts.settle(lostMatch("second"));
    // The first match turns up again (an old copy of it was played out a second time).
    await accounts.settle(first);
    const ann = await accounts.profile("ann");
    expect(ann.games).toBe(2);
    expect(ann.rating).toBe(START_RATING - 40);
    expect((await accounts.ladder("ann")).filter((r) => r.mine).length).toBe(1);
  });

  it("a paid-out match is no longer the one to come back to, but a newer one still is", async () => {
    const store = new MemoryStore();
    const accounts = new AccountService(store, () => 1);
    await store.setUser("ann", { activeRoom: "first", activeAt: 5 });
    await store.setUser("bob", { activeRoom: "elsewhere", activeAt: 5 });
    await accounts.settle(lostMatch("first"));
    expect((await store.getUser("ann")).activeRoom).toBe("");
    expect((await store.getUser("bob")).activeRoom).toBe("elsewhere");
  });

  it("a new name reaches the ladder row and keeps its numbers", async () => {
    const store = new MemoryStore();
    const accounts = new AccountService(store, () => 1);
    await accounts.settle(lostMatch("first"));
    const p = await accounts.setName("ann", "Annika");
    expect(p.name).toBe("Annika");
    expect(p.games).toBe(1);
    const row = (await accounts.ladder("ann")).find((r) => r.mine);
    expect(row?.name).toBe("Annika");
    expect(row?.rating).toBe(START_RATING - 20);
  });
});

describe("the match clock", () => {
  // The server reads a match without its lock and only takes the lock when advance() says something
  // changed, so a match that advance() leaves alone must really be untouched.
  it("leaves a match exactly as it was whenever it reports no change", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const m = newMatch(`m${seed}`, seed * 7919, 0);
      join(m, "ann", "Ann");
      if (seed % 2) join(m, "bob", "Bob");
      let quiet = 0;
      for (let now = 0; m.phase !== "over" && now < 600_000; now += 200) {
        const before = JSON.stringify(m);
        if (!advance(m, now)) {
          expect(JSON.stringify(m)).toBe(before);
          quiet++;
        }
      }
      expect(m.phase).toBe("over");
      expect(quiet).toBeGreaterThan(100);
    }
  });
});
