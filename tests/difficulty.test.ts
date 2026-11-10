import { describe, expect, it } from "vitest";
import { simulate } from "../src/game/rules/battle";
import { botTeam } from "../src/game/rules/bots";
import { hash } from "../src/game/rules/rng";
import { UNIT_COST, applyAction, boardCap, boardCount, isFinished, newRun, nextRound, type RunState } from "../src/game/rules/run";
import { MELEE_REACH, unitDef } from "../src/game/rules/units";

// A plain player who buys what the shop shows, favouring copies of what they own, and seats everything.
function playRound(start: RunState): RunState {
  let s = start;
  const owned = () => new Set([...s.board, ...s.bench].filter(Boolean).map((p) => p?.id));
  for (let buys = 0; buys < 3 && s.gold >= UNIT_COST; buys++) {
    const mine = owned();
    let slot = s.shop.findIndex((id) => id && mine.has(id));
    if (slot < 0) slot = s.shop.findIndex(Boolean);
    if (slot < 0) break;
    try {
      s = applyAction(s, { t: "buy", slot });
    } catch {
      break;
    }
  }
  // Everyone on the bench goes to the board while there is room: melee in front.
  for (let i = 0; i < s.bench.length; i++) {
    const p = s.bench[i];
    if (!p || boardCount(s.board) >= boardCap(s.round)) continue;
    const front = (unitDef(p.id)?.range ?? 0) <= MELEE_REACH;
    const order = front ? [1, 0, 2, 4, 3, 5] : [4, 3, 5, 1, 0, 2];
    const seat = order.find((n) => !s.board[n]);
    if (seat !== undefined) s = applyAction(s, { t: "move", from: { zone: "bench", i }, to: { zone: "board", i: seat } });
  }
  // A full bench would block buying: the weakest spare is sold.
  if (s.bench.every(Boolean)) s = applyAction(s, { t: "sell", from: { zone: "bench", i: 3 } });
  return s;
}

function playRun(seed: number): { wins: number; byRound: [number, boolean][] } {
  let s = newRun("t", seed);
  const byRound: [number, boolean][] = [];
  while (!isFinished(s)) {
    s = playRound(s);
    const won = simulate(s.board, botTeam(s.round, hash(seed, s.round * 104729)), hash(seed, s.round * 7919)).winner === 0;
    byRound.push([s.round, won]);
    s = nextRound(s, won);
  }
  return { wins: s.wins, byRound };
}

describe("difficulty against stand-in teams", () => {
  const runs = Array.from({ length: 2000 }, (_, i) => playRun(i + 1));
  const wins = runs.map((r) => r.wins);
  const mean = wins.reduce((a, b) => a + b, 0) / wins.length;

  it("reports", () => {
    const perRound: Record<number, [number, number]> = {};
    for (const r of runs) {
      for (const [round, won] of r.byRound) {
        const e = (perRound[round] ??= [0, 0]);
        e[1]++;
        if (won) e[0]++;
      }
    }
    const line = Object.entries(perRound).map(([k, [w, g]]) => `R${k}:${Math.round((w / g) * 100)}`).join(" ");
    console.log(`mean wins ${mean.toFixed(2)}, ten-win runs ${(wins.filter((w) => w >= 10).length / 20).toFixed(1)}%\n${line}`);
  });

  it("lets a plain player win some but not walk through", () => {
    expect(mean).toBeGreaterThan(3);
    expect(mean).toBeLessThan(7.5);
  });
});
