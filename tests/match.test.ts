import { describe, expect, it } from "vitest";
import { simulate, traits } from "../src/game/rules/battle";
import {
  CHAMPIONS, CHAMP_BOOST, MAX_PLAYERS, REJOIN_MS, leave, rejoin, suggest, PICK_ORDER, RuleError, act, advance, forfeit, join, lineUp, newMatch, picker, player, taken, teamBoard,
  type MatchState,
} from "../src/game/rules/match";
import { UNITS } from "../src/game/rules/units";

// Moves the clock to each phase end (or a bot's thinking time) until the match is over.
function playOut(m: MatchState, start = 0, maxSteps = 600): number {
  let now = start;
  let steps = 0;
  while (m.phase !== "over" && steps++ < maxSteps) {
    now = Math.max(now + 1500, Math.min(m.endsAt, now + 1500));
    advance(m, now);
  }
  return now;
}

function code(fn: () => void): string {
  try {
    fn();
    return "";
  } catch (e) {
    return e instanceof RuleError ? e.code : String(e);
  }
}

function started(humansIn = 1, seed = 42): MatchState {
  const m = newMatch("t", seed, 0);
  for (let i = 0; i < humansIn; i++) join(m, `h${i}`, `Human${i}`);
  advance(m, 20_000);
  return m;
}

describe("2v2 coaches' match", () => {
  it("suggests open champions: strong ones to ban, then a front line for a team without one", () => {
    const m = started(1);
    const me = m.players[0];
    const bans = suggest(m, me);
    expect(bans.length).toBeGreaterThan(0);
    expect(bans.every((x) => x.reason === "strong" && !taken(m).has(x.id))).toBe(true);
    let now = 20_000;
    while (m.phase === "ban") {
      now += 1500;
      advance(m, now);
    }
    const picks = suggest(m, me);
    expect(picks.length).toBe(3);
    expect(picks[0].reason).toBe("front");
  });

  it("fills empty seats with bots into two teams of two", () => {
    const m = started(1);
    expect(m.phase).toBe("ban");
    expect(m.players.length).toBe(MAX_PLAYERS);
    expect(m.players.map((p) => p.team)).toEqual([0, 0, 1, 1]);
    expect(m.players.filter((p) => p.bot).length).toBe(3);
  });

  it("a lone human's match runs to the end with a winner and four champions a side", () => {
    const m = started(1);
    playOut(m, 20_000);
    expect(m.phase).toBe("over");
    expect(m.winner === 0 || m.winner === 1).toBe(true);
    expect(Math.max(...m.score)).toBe(2);
    for (const p of m.players) {
      expect(p.champs.length).toBe(2);
      expect(p.place).toBe(p.team === m.winner ? 1 : 2);
    }
    // Every champion is distinct and none was banned.
    const all = m.players.flatMap((p) => p.champs);
    expect(new Set(all).size).toBe(8);
    for (const id of all) {
      expect(m.bans).not.toContain(id);
      expect(CHAMPIONS).toContain(id);
    }
  });

  it("bans once, picks only on your turn, and never takes a taken champion", () => {
    const m = started(2);
    const [a, b] = m.players;
    const first = CHAMPIONS[0];
    expect(code(() => act(m, a.id, { t: "ban", id: "boar_club" }))).toBe("badAction");
    act(m, a.id, { t: "ban", id: first });
    expect(code(() => act(m, a.id, { t: "ban", id: CHAMPIONS[1] }))).toBe("alreadyBanned");
    expect(code(() => act(m, b.id, { t: "ban", id: first }))).toBe("taken");
    act(m, b.id, { t: "ban", id: CHAMPIONS[1] });
    advance(m, 20_000 + 15_001);
    expect(m.phase).toBe("pick");
    expect(picker(m)?.id).toBe(m.players[PICK_ORDER[0]].id);
    // Seat 1 (b) is not first to pick.
    const free = CHAMPIONS.filter((id) => !taken(m).has(id));
    expect(code(() => act(m, b.id, { t: "pick", id: free[0] }))).toBe("notYourTurn");
    expect(code(() => act(m, a.id, { t: "pick", id: first }))).toBe("taken");
    act(m, a.id, { t: "pick", id: free[0] });
    // A second pick before the turn moves on is refused.
    expect(code(() => act(m, a.id, { t: "pick", id: free[1] }))).toBe("notYourTurn");
    advance(m, 20_000 + 15_002);
    expect(m.pickTurn).toBe(1);
    expect(taken(m).has(free[0])).toBe(true);
  });

  it("gives a supply item to the chosen champion and caps it", () => {
    const m = started(1);
    let now = 20_000;
    while (m.phase !== "plan") {
      now += 1500;
      advance(m, now);
    }
    const me = m.players[0];
    expect(me.offer.length).toBe(3);
    const item = me.offer[1];
    act(m, me.id, { t: "item", i: 1, champ: 1 });
    expect(me.gear[1]).toEqual([item]);
    expect(me.offer.length).toBe(0);
    expect(code(() => act(m, me.id, { t: "item", i: 0, champ: 0 }))).toBe("badAction");
    expect(code(() => act(m, me.id, { t: "buy" } as never))).toBe("badAction");
    act(m, me.id, { t: "tactic", id: "hunt" });
    expect(me.tactic).toBe("hunt");
    expect(code(() => act(m, me.id, { t: "tactic", id: "nap" } as never))).toBe("badAction");
    expect(teamBoard(m, 0).filter(Boolean).every((q) => q?.tactic !== undefined)).toBe(true);
  });

  it("a coach who surrenders loses even if the team wins", () => {
    const m = started(2);
    forfeit(m, "h1");
    playOut(m, 20_000);
    expect(player(m, "h1")?.place).toBe(2);
    expect(player(m, "h1")?.surrendered).toBe(true);
    expect(player(m, "h0")?.place).toBe(m.winner === 0 ? 1 : 2);
  });

  it("a refresh within 20 seconds keeps the seat; longer counts as surrendering", () => {
    const m = started(2);
    leave(m, "h0", 21_000);
    advance(m, 21_000 + REJOIN_MS - 1000);
    expect(player(m, "h0")?.surrendered).toBe(false);
    expect(m.phase).not.toBe("over");
    expect(rejoin(m, "h0")).toBe(true);
    expect(player(m, "h0")?.gone).toBe(false);
    leave(m, "h1", 30_000);
    advance(m, 30_000 + REJOIN_MS);
    expect(player(m, "h1")?.surrendered).toBe(true);
    expect(player(m, "h1")?.place).toBe(2);
    expect(rejoin(m, "h1")).toBe(false);
  });

  it("a lone human's refresh does not end the match; staying away does", () => {
    const m = started(1);
    leave(m, "h0", 21_000);
    advance(m, 22_000);
    expect(m.phase).not.toBe("over");
    advance(m, 21_000 + REJOIN_MS);
    expect(m.phase).toBe("over");
    expect(player(m, "h0")?.place).toBe(2);
  });

  it("the same seed gives the same match", () => {
    const a = started(1, 7);
    const b = started(1, 7);
    playOut(a, 20_000);
    playOut(b, 20_000);
    expect(a.score).toEqual(b.score);
    expect(a.players.map((p) => p.champs)).toEqual(b.players.map((p) => p.champs));
  });

  it("a match takes about five minutes or less", () => {
    const lengths: number[] = [];
    for (let s = 1; s <= 20; s++) {
      const m = started(1, s);
      lengths.push(playOut(m, 20_000) - 20_000);
    }
    const avg = lengths.reduce((n, x) => n + x, 0) / lengths.length;
    expect(avg).toBeLessThan(330_000);
  });

  it("lines up melee in front and ranged behind, raised by cost", () => {
    const melee = UNITS.find((u) => u.range <= 80 && u.cost === 1)!;
    const ranged = UNITS.find((u) => u.range > 80 && u.cost === 5)!;
    const board = lineUp([{ id: ranged.id, items: [] }, { id: melee.id, items: [] }]);
    const front = board.findIndex((p) => p?.id === melee.id);
    const back = board.findIndex((p) => p?.id === ranged.id);
    expect(front % 4).toBeLessThan(back % 4);
    expect(board[front]?.boost).toBe(CHAMP_BOOST[1]);
  });

  it("team boards fight and synergies count across both coaches", () => {
    const m = started(1);
    playOut(m, 20_000);
    const left = teamBoard(m, 0);
    expect(left.filter(Boolean).length).toBe(4);
    expect(Array.isArray(traits(left))).toBe(true);
    const r = simulate(left, teamBoard(m, 1), 99);
    expect(r.winner === 0 || r.winner === 1).toBe(true);
  });
});
