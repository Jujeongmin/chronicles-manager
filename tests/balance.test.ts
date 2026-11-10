import { describe, expect, it } from "vitest";
import { simulate, type Team } from "../src/game/rules/battle";
import { botTeam } from "../src/game/rules/bots";
import { unitDef, UNITS, type Family } from "../src/game/rules/units";

// Win rates over many mixed teams: a unit or family far from even would decide runs by itself.
function table() {
  const unit: Record<string, [number, number]> = {};
  const family: Record<string, [number, number]> = {};
  const note = (team: Team, won: boolean) => {
    const seen = new Set<Family>();
    for (const p of team) {
      if (!p) continue;
      const entry = (unit[p.id] ??= [0, 0]);
      entry[1]++;
      if (won) entry[0]++;
      const f = unitDef(p.id)?.family;
      if (f) seen.add(f);
    }
    for (const f of seen) {
      const entry = (family[f] ??= [0, 0]);
      entry[1]++;
      if (won) entry[0]++;
    }
  };
  let ticks = 0;
  const games = 4000;
  for (let i = 0; i < games; i++) {
    const a = botTeam(7, i * 2 + 1);
    const b = botTeam(7, i * 2 + 2);
    const r = simulate(a, b, i);
    ticks += r.ticks;
    note(a, r.winner === 0);
    note(b, r.winner === 1);
  }
  return { unit, family, seconds: ticks / games / 20 };
}

const rate = ([wins, games]: [number, number]) => wins / games;

describe("balance", () => {
  const { unit, family, seconds } = table();

  it("reports", () => {
    const line = (o: Record<string, [number, number]>) =>
      Object.entries(o).sort((x, y) => rate(y[1]) - rate(x[1])).map(([k, v]) => `${k} ${(rate(v) * 100).toFixed(0)}`).join(", ");
    console.log(`families: ${line(family)}\nunits: ${line(unit)}\nmean fight: ${seconds.toFixed(1)}s`);
  });

  it("keeps every family between 38% and 62%", () => {
    for (const [k, v] of Object.entries(family)) {
      expect(rate(v), k).toBeGreaterThan(0.38);
      expect(rate(v), k).toBeLessThan(0.62);
    }
  });

  it("keeps a fight between 8 and 28 seconds on average", () => {
    expect(seconds).toBeGreaterThan(8);
    expect(seconds).toBeLessThan(28);
  });

  it("has seen every unit", () => {
    for (const u of UNITS) expect(unit[u.id], u.id).toBeTruthy();
  });
});
