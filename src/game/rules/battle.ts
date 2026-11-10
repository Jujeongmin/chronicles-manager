import { Rng } from "./rng";
import { FAMILIES, MELEE_REACH, STAR_POWER, unitDef, type Family, type Shot, type UnitDef } from "./units";

// The auto-battle. It only ever uses seeded randomness and plain arithmetic, so the server and the
// client get the same fight from the same two teams and seed: the server decides, the client shows it.

export interface Piece {
  id: string;
  star: number;
}

export type Team = (Piece | null)[];

export const BOARD_SLOTS = 6;
export const TICKS_PER_SECOND = 20;
// From here on everyone takes growing damage, so no fight can stall.
export const OVERTIME_TICK = 420;
const LAST_TICK = 1400;
const MOVE_PER_TICK = 2.3;
const SHOT_PER_TICK = 11;
const ATTACK_WINDUP = 8;
const CAST_WINDUP = 10;
const MANA_ON_ATTACK = 12;
const MANA_ON_HIT = 6;
const CROWD_RADIUS = 20;

// On the ground band of every backdrop: the upper part of the field is scenery.
const ROW_Y = [170, 207, 244];
// Rows are staggered so tall sprites in one row do not hide the row behind them.
const ROW_STAGGER = [-18, 0, 18];

// Slots 0-2 are the front row, 3-5 the back row.
export function slotPosition(side: 0 | 1, slot: number): { x: number; y: number } {
  const back = slot >= 3;
  const stagger = ROW_STAGGER[slot % 3];
  const x = side === 0 ? (back ? 112 : 192) + stagger : (back ? 368 : 288) - stagger;
  return { x, y: ROW_Y[slot % 3] };
}

export interface Synergy {
  family: Family;
  count: number;
  level: 0 | 1 | 2;
}

export function synergies(team: Team): Synergy[] {
  const counts = new Map<Family, number>();
  for (const p of team) {
    const def = p ? unitDef(p.id) : undefined;
    if (def) counts.set(def.family, (counts.get(def.family) ?? 0) + 1);
  }
  const out: Synergy[] = [];
  for (const family of Object.keys(FAMILIES) as Family[]) {
    const count = counts.get(family) ?? 0;
    if (count > 0) out.push({ family, count, level: count >= 4 ? 2 : count >= 2 ? 1 : 0 });
  }
  return out;
}

export interface Fighter {
  uid: number;
  side: 0 | 1;
  def: UnitDef;
  star: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  atk: number;
  shield: number;
  mana: number;
  interval: number;
  crit: number;
  lifesteal: number;
  manaGain: number;
  cooldown: number;
  windup: number;
  casting: boolean;
  stunned: number;
  rally: number;
  rallyTicks: number;
  target: number;
  moving: boolean;
  alive: boolean;
}

export interface ShotState {
  id: number;
  kind: Shot;
  from: number;
  target: number;
  x: number;
  y: number;
  damage: number;
  crit: boolean;
  fromSkill: boolean;
}

export type BattleEvent =
  | { k: "attack"; u: number }
  | { k: "cast"; u: number }
  | { k: "hit"; u: number; n: number; crit: boolean; magic: boolean }
  | { k: "heal"; u: number; n: number }
  | { k: "shield"; u: number }
  | { k: "stun"; u: number }
  | { k: "cleave"; x: number; y: number; radius: number }
  | { k: "leap"; u: number }
  | { k: "rally"; side: 0 | 1 }
  | { k: "die"; u: number }
  | { k: "overtime" };

function dist2(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
}

export class Battle {
  readonly fighters: Fighter[] = [];
  shots: ShotState[] = [];
  tick = 0;
  // 0 or 1 once the fight is over.
  winner: 0 | 1 | null = null;

  private readonly rng: Rng;
  private events: BattleEvent[] = [];
  private nextShot = 1;

  constructor(left: Team, right: Team, seed: number) {
    this.rng = new Rng(seed);
    this.place(left, 0);
    this.place(right, 1);
    this.settleIfOver();
  }

  private place(team: Team, side: 0 | 1): void {
    const bonus = new Map(synergies(team).map((s) => [s.family, s.level]));
    team.slice(0, BOARD_SLOTS).forEach((piece, slot) => {
      const def = piece ? unitDef(piece.id) : undefined;
      if (!piece || !def) return;
      const star = Math.max(1, Math.min(3, Math.floor(piece.star)));
      const level = bonus.get(def.family) ?? 0;
      const pick = (one: number, two: number) => (level === 2 ? two : level === 1 ? one : 0);
      const power = STAR_POWER[star];
      const hp = Math.floor(def.hp * power * (def.family === "boar" ? 1 + pick(0.15, 0.35) : 1));
      const atk = Math.floor(def.atk * power * (def.family === "ogre" ? 1 + pick(0.15, 0.35) : 1));
      const speed = def.family === "lizard" ? 1 + pick(0.15, 0.4) : 1;
      const { x, y } = slotPosition(side, slot);
      this.fighters.push({
        uid: this.fighters.length, side, def, star, x, y, hp, maxHp: hp, atk, shield: 0, mana: 0,
        interval: Math.max(8, Math.floor(def.interval / speed)),
        crit: def.family === "fox" ? pick(0.15, 0.35) : 0,
        lifesteal: def.family === "ghost" ? pick(0.12, 0.3) : 0,
        manaGain: def.family === "jelly" ? 1 + pick(0.3, 0.7) : 1,
        cooldown: 6 + slot, windup: 0, casting: false, stunned: 0, rally: 0, rallyTicks: 0, target: -1, moving: false, alive: true,
      });
    });
  }

  get over(): boolean {
    return this.winner !== null;
  }

  // One tick; answers what happened in it (the same array is reused by the next tick).
  step(): BattleEvent[] {
    this.events = [];
    if (this.over) return this.events;
    this.tick++;
    const forward = this.tick % 2 === 0;
    const count = this.fighters.length;
    for (let i = 0; i < count; i++) this.act(this.fighters[forward ? i : count - 1 - i]);
    this.spread();
    this.flyShots();
    if (this.tick >= OVERTIME_TICK && this.tick % 10 === 0) this.overtime();
    this.settleIfOver();
    if (!this.over && this.tick >= LAST_TICK) this.endByHealth();
    return this.events;
  }

  private act(f: Fighter): void {
    if (!f.alive) return;
    f.moving = false;
    if (f.rallyTicks > 0 && --f.rallyTicks === 0) f.rally = 0;
    if (f.stunned > 0) {
      f.stunned--;
      f.windup = 0;
      return;
    }
    if (f.windup > 0) {
      if (--f.windup === 0) {
        if (f.casting) this.castSkill(f);
        else this.landAttack(f);
        f.casting = false;
      }
      return;
    }
    if (f.cooldown > 0) f.cooldown--;
    if (f.mana >= f.def.mana) {
      f.mana = 0;
      f.casting = true;
      f.windup = CAST_WINDUP;
      this.events.push({ k: "cast", u: f.uid });
      return;
    }
    const target = this.currentTarget(f);
    if (!target) return;
    const reach = f.def.range + 6;
    if (dist2(f, target) <= reach * reach) {
      if (f.cooldown <= 0) {
        f.cooldown = f.interval;
        f.windup = ATTACK_WINDUP;
        this.events.push({ k: "attack", u: f.uid });
      }
      return;
    }
    const dx = target.x - f.x;
    const dy = target.y - f.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    f.x += (dx / length) * MOVE_PER_TICK;
    f.y += (dy / length) * MOVE_PER_TICK;
    f.moving = true;
  }

  private currentTarget(f: Fighter): Fighter | null {
    const held = f.target >= 0 ? this.fighters[f.target] : null;
    if (held && held.alive) return held;
    let best: Fighter | null = null;
    let bestD = Infinity;
    for (const o of this.fighters) {
      if (!o.alive || o.side === f.side) continue;
      const d = dist2(f, o);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    f.target = best ? best.uid : -1;
    return best;
  }

  private attackDamage(f: Fighter, percent: number): { damage: number; crit: boolean } {
    const crit = f.crit > 0 && this.rng.next() < f.crit;
    const atk = f.atk * (1 + f.rally / 100);
    return { damage: Math.floor((atk * percent * (crit ? 1.6 : 1)) / 100), crit };
  }

  private landAttack(f: Fighter): void {
    const target = this.currentTarget(f);
    if (!target) return;
    const { damage, crit } = this.attackDamage(f, 100);
    if (f.def.range > MELEE_REACH && f.def.shot) this.fire(f, target, f.def.shot, damage, crit, false);
    else this.hurt(target, damage, crit, false, f);
    this.gainMana(f, MANA_ON_ATTACK);
  }

  private fire(f: Fighter, target: Fighter, kind: Shot, damage: number, crit: boolean, fromSkill: boolean): void {
    this.shots.push({ id: this.nextShot++, kind, from: f.uid, target: target.uid, x: f.x, y: f.y - 22, damage, crit, fromSkill });
  }

  private flyShots(): void {
    const left: ShotState[] = [];
    for (const s of this.shots) {
      const target = this.fighters[s.target];
      if (!target.alive) continue;
      const dx = target.x - s.x;
      const dy = target.y - 22 - s.y;
      const length = Math.sqrt(dx * dx + dy * dy);
      if (length <= SHOT_PER_TICK) {
        this.hurt(target, s.damage, s.crit, s.kind === "orb", this.fighters[s.from]);
        continue;
      }
      s.x += (dx / length) * SHOT_PER_TICK;
      s.y += (dy / length) * SHOT_PER_TICK;
      left.push(s);
    }
    this.shots = left;
  }

  private gainMana(f: Fighter, amount: number): void {
    f.mana = Math.min(f.def.mana, f.mana + amount * f.manaGain);
  }

  private hurt(target: Fighter, damage: number, crit: boolean, magic: boolean, by: Fighter | null): void {
    if (!target.alive || damage <= 0) return;
    let left = damage;
    if (target.shield > 0) {
      const taken = Math.min(target.shield, left);
      target.shield -= taken;
      left -= taken;
    }
    target.hp -= left;
    this.events.push({ k: "hit", u: target.uid, n: damage, crit, magic });
    if (by) {
      this.gainMana(target, MANA_ON_HIT);
      if (by.alive && by.lifesteal > 0 && left > 0) {
        const back = Math.floor(left * by.lifesteal);
        if (back > 0) by.hp = Math.min(by.maxHp, by.hp + back);
      }
    }
    if (target.hp <= 0) {
      target.hp = 0;
      target.alive = false;
      target.moving = false;
      this.events.push({ k: "die", u: target.uid });
    }
  }

  private castSkill(f: Fighter): void {
    const skill = f.def.skill;
    switch (skill.kind) {
      case "strike": {
        const target = this.currentTarget(f);
        if (!target) return;
        const { damage, crit } = this.attackDamage(f, skill.power);
        if (f.def.shot) this.fire(f, target, f.def.shot, damage, crit, true);
        else this.hurt(target, damage, crit, false, f);
        return;
      }
      case "cleave": {
        const target = this.currentTarget(f);
        if (!target) return;
        const { x, y } = target;
        this.events.push({ k: "cleave", x, y, radius: skill.radius });
        for (const o of this.fighters) {
          if (!o.alive || o.side === f.side || dist2(o, { x, y }) > skill.radius * skill.radius) continue;
          const { damage, crit } = this.attackDamage(f, skill.power);
          this.hurt(o, damage, crit, true, f);
        }
        return;
      }
      case "volley": {
        const foes = this.fighters.filter((o) => o.alive && o.side !== f.side);
        if (foes.length === 0 || !f.def.shot) return;
        for (let i = 0; i < skill.shots; i++) {
          const { damage, crit } = this.attackDamage(f, skill.power);
          this.fire(f, foes[this.rng.int(foes.length)], f.def.shot, damage, crit, true);
        }
        return;
      }
      case "heal": {
        let lowest: Fighter | null = null;
        for (const o of this.fighters) {
          if (!o.alive || o.side !== f.side) continue;
          if (!lowest || o.hp / o.maxHp < lowest.hp / lowest.maxHp) lowest = o;
        }
        if (!lowest) return;
        const amount = Math.floor((f.atk * skill.power) / 100);
        lowest.hp = Math.min(lowest.maxHp, lowest.hp + amount);
        this.events.push({ k: "heal", u: lowest.uid, n: amount });
        return;
      }
      case "shield":
        f.shield += Math.floor((f.maxHp * skill.percent) / 100);
        this.events.push({ k: "shield", u: f.uid });
        return;
      case "leap": {
        let far: Fighter | null = null;
        let farD = -1;
        for (const o of this.fighters) {
          if (!o.alive || o.side === f.side) continue;
          const d = dist2(f, o);
          if (d > farD) {
            farD = d;
            far = o;
          }
        }
        if (!far) return;
        f.x = far.x + (far.side === 0 ? -26 : 26);
        f.y = far.y;
        f.target = far.uid;
        this.events.push({ k: "leap", u: f.uid });
        const { damage, crit } = this.attackDamage(f, skill.power);
        this.hurt(far, damage, crit, false, f);
        return;
      }
      case "stun": {
        const target = this.currentTarget(f);
        if (!target) return;
        const { damage, crit } = this.attackDamage(f, skill.power);
        this.hurt(target, damage, crit, true, f);
        if (target.alive) {
          target.stunned = Math.max(target.stunned, skill.ticks);
          target.casting = false;
          this.events.push({ k: "stun", u: target.uid });
        }
        return;
      }
      case "rally":
        for (const o of this.fighters) {
          if (!o.alive || o.side !== f.side) continue;
          o.rally = skill.percent;
          o.rallyTicks = skill.ticks;
        }
        this.events.push({ k: "rally", side: f.side });
        return;
    }
  }

  // Keeps fighters from standing inside one another.
  private spread(): void {
    const list = this.fighters;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= CROWD_RADIUS * CROWD_RADIUS) continue;
        // Standing exactly together has no direction: step apart by who came first.
        const length = Math.sqrt(d2) || 1;
        const nx = d2 === 0 ? 0 : dx / length;
        const ny = d2 === 0 ? 1 : dy / length;
        a.x += nx * 0.5;
        a.y += ny * 0.5;
        b.x -= nx * 0.5;
        b.y -= ny * 0.5;
      }
    }
    for (const f of list) f.y = Math.max(154, Math.min(254, f.y));
  }

  private overtime(): void {
    if (this.tick === OVERTIME_TICK) this.events.push({ k: "overtime" });
    const percent = 1 + (this.tick - OVERTIME_TICK) / 40;
    for (const f of this.fighters) if (f.alive) this.hurt(f, Math.ceil((f.maxHp * percent) / 100), false, true, null);
  }

  private settleIfOver(): void {
    const left = this.fighters.some((f) => f.alive && f.side === 0);
    const right = this.fighters.some((f) => f.alive && f.side === 1);
    if (left && right) return;
    if (left) this.winner = 0;
    else if (right) this.winner = 1;
    else this.endByHealth();
  }

  private endByHealth(): void {
    const sum = (side: 0 | 1) => this.fighters.reduce((n, f) => (f.side === side ? n + f.hp : n), 0);
    const a = sum(0);
    const b = sum(1);
    this.winner = a > b ? 0 : b > a ? 1 : this.rng.int(2) === 0 ? 0 : 1;
    this.shots = [];
  }
}

export interface BattleResult {
  winner: 0 | 1;
  ticks: number;
}

export function simulate(left: Team, right: Team, seed: number): BattleResult {
  const battle = new Battle(left, right, seed);
  while (!battle.over) battle.step();
  return { winner: battle.winner as 0 | 1, ticks: battle.tick };
}
