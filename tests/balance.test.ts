import { describe, expect, it } from "vitest";
import { simulate } from "../src/game/rules/battle";
import { CHAMPIONS, lineUp } from "../src/game/rules/match";
import { Rng } from "../src/game/rules/rng";

// Paid growth must count in ranked play, but not settle it: a team grown to the top (level 10, three
// stars) against other champions at level 5 with no stars should win about three games in four.
describe("balance: full growth against level 5", () => {
  it("wins 70-80% of fights", () => {
    const rng = new Rng(1);
    let wins = 0;
    let games = 0;
    for (let i = 0; i < 200; i++) {
      // Two different teams of four, as in a real match (a mirror match is decided by any edge at all).
      const pool = CHAMPIONS.slice();
      const team: string[] = [];
      while (team.length < 8) team.push(pool.splice(rng.int(pool.length), 1)[0]);
      const grown = lineUp(team.slice(0, 4).map((id) => ({ id, items: [], level: 10, stars: 3 })));
      const plain = lineUp(team.slice(4).map((id) => ({ id, items: [], level: 5, stars: 0 })));
      // Each side once on the left.
      const a = simulate(grown, plain, 1000 + i);
      const b = simulate(plain, grown, 2000 + i);
      wins += a.winner === 0 ? 1 : a.winner === null ? 0.5 : 0;
      wins += b.winner === 1 ? 1 : b.winner === null ? 0.5 : 0;
      games += 2;
    }
    const rate = wins / games;
    console.log(`full growth vs level 5: ${(rate * 100).toFixed(1)}% over ${games} fights`);
    expect(rate).toBeGreaterThanOrEqual(0.7);
    expect(rate).toBeLessThanOrEqual(0.8);
  });
});
