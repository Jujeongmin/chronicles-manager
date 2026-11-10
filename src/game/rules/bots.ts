import { BOARD_SLOTS, type Piece, type Team } from "./battle";
import { Rng } from "./rng";
import { boardCap, rollUnit } from "./run";
import { MELEE_REACH, unitDef } from "./units";

// Stand-in opponents for when no player's team of that round is on file yet.

export const BOT_NAMES = ["발할라 수련생", "떠도는 망령", "까마귀 전령", "서리 정찰병", "룬 새김꾼", "검은 숲지기", "황금 뿔 전사", "심연 순례자"];

function starFor(round: number, rng: Rng): number {
  const roll = rng.int(100);
  if (round >= 10) return roll < 5 ? 3 : roll < 40 ? 2 : 1;
  if (round >= 7) return roll < 24 ? 2 : 1;
  if (round >= 4) return roll < 10 ? 2 : 1;
  return 1;
}

export function botTeam(round: number, seed: number): Team {
  const rng = new Rng(seed);
  // A family is favoured so bots have synergy, as players will.
  const pieces: Piece[] = [];
  const want = boardCap(round);
  let family: string | null = null;
  for (let tries = 0; pieces.length < want && tries < 60; tries++) {
    // A step behind the shop's odds, as a player's board is mostly what they bought rounds ago.
    const def = rollUnit(rng, Math.max(1, round - 2));
    if (family && def.family !== family && tries % 2 === 0) continue;
    family ??= def.family;
    pieces.push({ id: def.id, star: starFor(round, rng) });
  }
  const team: Team = new Array<Piece | null>(BOARD_SLOTS).fill(null);
  const fronts = pieces.filter((p) => (unitDef(p.id)?.range ?? 0) <= MELEE_REACH);
  const backs = pieces.filter((p) => (unitDef(p.id)?.range ?? 0) > MELEE_REACH);
  const order = [1, 0, 2, 4, 3, 5];
  [...fronts, ...backs].forEach((p, i) => {
    const preferBack = backs.includes(p);
    const open = preferBack ? [4, 3, 5, 1, 0, 2].find((s) => !team[s]) : order.find((s) => !team[s]);
    if (open !== undefined && i < BOARD_SLOTS) team[open] = p;
  });
  return team;
}
