import { itemStats } from "./items";
import { Rng } from "./rng";
import { CLASSES, MELEE_REACH, ORIGINS, STAR_POWER, TRAIT_STEPS, unitDef, type Shot, type Trait, type UnitDef } from "./units";

// The auto-battle. It only ever uses seeded randomness and plain arithmetic, so the server and the
// client get the same fight from the same two teams and seed: the server decides, the client shows it.

export interface Piece {
  id: string;
  star: number;
  items?: string[];
  // Extra health and attack multiplier (champions of cheaper units are raised to stand with dearer ones).
  boost?: number;
  // Extra attack multiplier on top (champion fights run faster than shop fights).
  fury?: number;
  // Skill power multiplier (a champion's stars).
  skill?: number;
  // A coach's order for this fight (2v2 matches).
  tactic?: Tactic;
}

// none (balanced): a little of everything. assault: hit harder, guard less (beats hunt). guard: sturdier,
// hit softer (beats assault). hunt: go for the weakest enemy and pierce half its armor (beats guard).
export type Tactic = "none" | "assault" | "guard" | "hunt";
export const TACTICS: Tactic[] = ["none", "assault", "guard", "hunt"];

export type Team = (Piece | null)[];

// A side of the board: 4 columns (0 = front) by 3 rows. Slot = row * COLS + col.
export const BOARD_COLS = 4;
export const BOARD_ROWS = 3;
export const BOARD_SLOTS = BOARD_COLS * BOARD_ROWS;
export const TICKS_PER_SECOND = 20;
// From here on everyone takes growing damage, so no fight can stall.
export const OVERTIME_TICK = 320;
export const LAST_TICK = 900;
const MOVE_PER_TICK = 2.3;
const SHOT_PER_TICK = 11;
const ATTACK_WINDUP = 8;
const CAST_WINDUP = 10;
const MANA_ON_ATTACK = 10;
const MANA_ON_HIT = 5;
const CROWD_RADIUS = 18;
const FIELD_TOP = 150;
const FIELD_BOTTOM = 256;

// On the ground band of every backdrop: the upper part of the field is scenery.
const ROW_Y = [178, 211, 244];
const COL_STEP = 44;

export function slotPosition(side: 0 | 1, slot: number): { x: number; y: number } {
  const row = Math.floor(slot / BOARD_COLS);
  const col = slot % BOARD_COLS;
  // Rows lean a little so a tall sprite in front does not cover the one behind it.
  const lean = (row - 1) * 6;
  const x = side === 0 ? 214 - col * COL_STEP - lean : 266 + col * COL_STEP + lean;
  return { x, y: ROW_Y[row] };
}

export interface TraitLevel {
  trait: Trait;
  count: number;
  // Index of the step reached, 0 for none.
  level: number;
}

// Each distinct unit counts once toward its two traits.
export function traits(team: Team): TraitLevel[] {
  const seen = new Set<string>();
  const counts = new Map<Trait, number>();
  for (const p of team) {
    if (!p || seen.has(p.id)) continue;
    const def = unitDef(p.id);
    if (!def) continue;
    seen.add(p.id);
    counts.set(def.origin, (counts.get(def.origin) ?? 0) + 1);
    counts.set(def.cls, (counts.get(def.cls) ?? 0) + 1);
  }
  const out: TraitLevel[] = [];
  for (const trait of [...ORIGINS, ...CLASSES] as Trait[]) {
    const count = counts.get(trait) ?? 0;
    if (count === 0) continue;
    const steps = TRAIT_STEPS[trait];
    let level = 0;
    while (level < steps.length && count >= steps[level]) level++;
    out.push({ trait, count, level });
  }
  // Active first, then by how close the next step is.
  return out.sort((a, b) => b.level - a.level || b.count - a.count);
}

export interface Fighter {
  uid: number;
  side: 0 | 1;
  slot: number;
  def: UnitDef;
  star: number;
  items: string[];
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  atk: number;
  armor: number;
  power: number;
  shield: number;
  mana: number;
  interval: number;
  crit: number;
  critDamage: number;
  amp: number;
  lifesteal: number;
  manaGain: number;
  regen: number;
  revive: boolean;
  thorns: boolean;
  focus: boolean;
  // Targets the enemy with the least health instead of the nearest.
  hunt: boolean;
  giantSlayer: boolean;
  chill: boolean;
  burn: boolean;
  mending: boolean;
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
  // `by` is the uid of whoever dealt it, -1 for none (overtime, reflected damage).
  | { k: "hit"; u: number; n: number; crit: boolean; magic: boolean; by: number }
  | { k: "heal"; u: number; n: number }
  | { k: "shield"; u: number }
  | { k: "stun"; u: number }
  | { k: "cleave"; x: number; y: number; radius: number }
  | { k: "leap"; u: number }
  | { k: "rally"; side: 0 | 1 }
  | { k: "revive"; u: number }
  | { k: "die"; u: number; by: number }
  | { k: "overtime" };

function dist2(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
}

function step(levels: Map<Trait, number>, trait: Trait, values: number[]): number {
  const level = levels.get(trait) ?? 0;
  return level > 0 ? values[Math.min(level, values.length) - 1] : 0;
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
    const levels = new Map(traits(team).map((t) => [t.trait, t.level]));
    const teamArmor = step(levels, "guardian", [20, 50]);
    const teamRegen = step(levels, "mystic", [2.5]);
    const heroAmp = step(levels, "hero", [5, 10, 15]);
    team.slice(0, BOARD_SLOTS).forEach((piece, slot) => {
      const def = piece ? unitDef(piece.id) : undefined;
      if (!piece || !def) return;
      const star = Math.max(1, Math.min(3, Math.floor(piece.star)));
      const items = (piece.items ?? []).slice(0, 3);
      const bonus = { atkPct: 0, speedPct: 0, power: 0, mana: 0, armor: 0, hp: 0, crit: 0, lifesteal: 0 };
      const specials = new Set<string>();
      for (const it of items) {
        const s = itemStats(it);
        bonus.atkPct += s.atkPct ?? 0;
        bonus.speedPct += s.speedPct ?? 0;
        bonus.power += s.power ?? 0;
        bonus.mana += s.mana ?? 0;
        bonus.armor += s.armor ?? 0;
        bonus.hp += s.hp ?? 0;
        bonus.crit += s.crit ?? 0;
        bonus.lifesteal += s.lifesteal ?? 0;
        if (s.special) specials.add(s.special);
      }
      const mine = (trait: Trait, values: number[]) => (def.origin === trait || def.cls === trait ? step(levels, trait, values) : 0);
      const boost = typeof piece.boost === "number" && piece.boost > 0 && piece.boost <= 20 ? piece.boost : 1;
      const power = STAR_POWER[star] * boost;
      const tactic = piece.tactic;
      const tAtk = tactic === "assault" ? 1.2 : tactic === "guard" ? 0.9 : tactic === "none" ? 1.05 : 1;
      const tHp = tactic === "guard" ? 1.2 : tactic === "none" ? 1.05 : 1;
      const tArmor = tactic === "assault" ? -15 : tactic === "guard" ? 20 : 0;
      const hp = Math.floor((def.hp * power * tHp + bonus.hp) * (1 + mine("boar", [30]) / 100));
      const fury = typeof piece.fury === "number" && piece.fury > 0 && piece.fury <= 4 ? piece.fury : 1;
      const atk = Math.floor(def.atk * power * fury * tAtk * (1 + (bonus.atkPct + mine("ogre", [30])) / 100));
      const speed = 1 + (bonus.speedPct + mine("lizard", [35]) + mine("ranger", [25, 60])) / 100;
      const { x, y } = slotPosition(side, slot);
      const shieldPct = mine("scarecrow", [30]) + (specials.has("ward") ? 25 : 0);
      this.fighters.push({
        uid: this.fighters.length, side, slot, def, star, items, x, y, hp, maxHp: hp, atk,
        armor: Math.max(0, def.armor + bonus.armor + teamArmor + tArmor),
        power: (1 + (bonus.power + mine("mage", [40, 90])) / 100) * (typeof piece.skill === "number" && piece.skill > 0 && piece.skill <= 3 ? piece.skill : 1),
        shield: Math.floor((hp * shieldPct) / 100),
        mana: Math.min(def.mana - 1, def.startMana + bonus.mana),
        interval: Math.max(7, Math.floor(def.interval / speed)),
        crit: (bonus.crit + mine("fox", [30])) / 100,
        critDamage: 0.5 + mine("assassin", [30, 70]) / 100,
        amp: (mine("warrior", [25, 45]) + heroAmp) / 100,
        lifesteal: (bonus.lifesteal + mine("ghost", [25])) / 100,
        manaGain: 1 + (mine("jelly", [60, 100]) + (specials.has("manaFlow") ? 30 : 0)) / 100,
        regen: teamRegen + (specials.has("regen") ? 2 : 0),
        revive: specials.has("revive"),
        thorns: specials.has("thorns"),
        focus: specials.has("focus"),
        hunt: tactic === "hunt",
        giantSlayer: specials.has("giantSlayer"),
        chill: specials.has("chill"),
        burn: specials.has("burn"),
        mending: specials.has("mending"),
        cooldown: 6 + (slot % BOARD_COLS) * 2, windup: 0, casting: false, stunned: 0, rally: 0, rallyTicks: 0, target: -1, moving: false, alive: true,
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
    if (this.tick === 1) this.assassinsLeap();
    const forward = this.tick % 2 === 0;
    const count = this.fighters.length;
    for (let i = 0; i < count; i++) this.act(this.fighters[forward ? i : count - 1 - i]);
    if (this.tick % TICKS_PER_SECOND === 0) this.regenerate();
    this.spread();
    this.flyShots();
    if (this.tick >= OVERTIME_TICK && this.tick % 10 === 0) this.overtime();
    this.settleIfOver();
    if (!this.over && this.tick >= LAST_TICK) this.endByHealth();
    return this.events;
  }

  // Assassins open the fight behind the enemy line.
  private assassinsLeap(): void {
    for (const f of this.fighters) {
      if (!f.alive || f.def.cls !== "assassin") continue;
      let back: Fighter | null = null;
      for (const o of this.fighters) {
        if (!o.alive || o.side === f.side) continue;
        if (!back || (f.side === 0 ? o.x > back.x : o.x < back.x)) back = o;
      }
      if (!back) continue;
      f.x = back.x + (f.side === 0 ? 24 : -24);
      f.y = back.y;
      f.target = back.uid;
      this.events.push({ k: "leap", u: f.uid });
    }
  }

  private regenerate(): void {
    for (const f of this.fighters) {
      if (!f.alive || f.regen <= 0 || f.hp >= f.maxHp) continue;
      const amount = Math.floor((f.maxHp * f.regen) / 100);
      if (amount > 0) f.hp = Math.min(f.maxHp, f.hp + amount);
    }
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
      const d = f.hunt ? o.hp * 1000 + dist2(f, o) / 1000 : dist2(f, o);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    f.target = best ? best.uid : -1;
    return best;
  }

  private attackDamage(f: Fighter, percent: number, skill: boolean): { damage: number; crit: boolean } {
    const crit = f.crit > 0 && this.rng.next() < f.crit;
    const atk = f.atk * (1 + f.rally / 100) * (skill ? f.power : 1) * (1 + f.amp);
    return { damage: Math.floor((atk * percent * (crit ? 1 + f.critDamage : 1)) / 100), crit };
  }

  private landAttack(f: Fighter): void {
    const target = this.currentTarget(f);
    if (!target) return;
    const { damage, crit } = this.attackDamage(f, 100, false);
    if (f.def.range > MELEE_REACH && f.def.shot) this.fire(f, target, f.def.shot, damage, crit, false);
    else this.hurt(target, damage, crit, false, f);
    this.gainMana(f, MANA_ON_ATTACK + (f.focus ? 8 : 0));
    if (f.burn && target.alive) this.hurt(target, Math.floor(target.maxHp * 0.02), false, true, f);
    if (f.chill && target.alive) target.cooldown += 6;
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
        this.hurt(target, s.damage, s.crit, s.kind === "orb" || s.fromSkill, this.fighters[s.from]);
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

  private hurt(target: Fighter, raw: number, crit: boolean, magic: boolean, by: Fighter | null): void {
    if (!target.alive || raw <= 0) return;
    let damage = raw;
    if (by?.giantSlayer && target.maxHp >= 1500) damage = Math.floor(damage * 1.4);
    const armor = by?.hunt ? Math.floor(target.armor / 2) : target.armor;
    if (!magic) damage = Math.floor((damage * 100) / (100 + Math.max(0, armor)));
    if (damage <= 0) damage = 1;
    let left = damage;
    if (target.shield > 0) {
      const taken = Math.min(target.shield, left);
      target.shield -= taken;
      left -= taken;
    }
    target.hp -= left;
    this.events.push({ k: "hit", u: target.uid, n: damage, crit, magic, by: by ? by.uid : -1 });
    if (by) {
      this.gainMana(target, MANA_ON_HIT);
      if (by.alive && by.lifesteal > 0 && left > 0) {
        const back = Math.floor(left * by.lifesteal);
        if (back > 0) by.hp = Math.min(by.maxHp, by.hp + back);
      }
      if (target.thorns && !magic && by.alive && by.def.range <= MELEE_REACH) {
        const back = Math.floor(damage * 0.25);
        if (back > 0) this.hurt(by, back, false, true, null);
      }
    }
    if (target.hp <= 0) {
      if (target.revive) {
        target.revive = false;
        target.hp = Math.floor(target.maxHp * 0.4);
        target.shield = 0;
        this.events.push({ k: "revive", u: target.uid });
        return;
      }
      target.hp = 0;
      target.alive = false;
      target.moving = false;
      this.events.push({ k: "die", u: target.uid, by: by ? by.uid : -1 });
    }
  }

  private castSkill(f: Fighter): void {
    const skill = f.def.skill;
    if (f.mending) f.hp = Math.min(f.maxHp, f.hp + Math.floor(f.maxHp * 0.15));
    switch (skill.kind) {
      case "strike": {
        const target = this.currentTarget(f);
        if (!target) return;
        const { damage, crit } = this.attackDamage(f, skill.power, true);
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
          const { damage, crit } = this.attackDamage(f, skill.power, true);
          this.hurt(o, damage, crit, true, f);
        }
        return;
      }
      case "volley": {
        const foes = this.fighters.filter((o) => o.alive && o.side !== f.side);
        if (foes.length === 0 || !f.def.shot) return;
        for (let i = 0; i < skill.shots; i++) {
          const { damage, crit } = this.attackDamage(f, skill.power, true);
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
        const amount = Math.floor((f.atk * skill.power * f.power) / 100);
        lowest.hp = Math.min(lowest.maxHp, lowest.hp + amount);
        this.events.push({ k: "heal", u: lowest.uid, n: amount });
        return;
      }
      case "shield":
        f.shield += Math.floor((f.maxHp * skill.percent * f.power) / 100);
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
        const { damage, crit } = this.attackDamage(f, skill.power, true);
        this.hurt(far, damage, crit, false, f);
        return;
      }
      case "stun": {
        const target = this.currentTarget(f);
        if (!target) return;
        const { damage, crit } = this.attackDamage(f, skill.power, true);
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
          o.rally = Math.floor(skill.percent * f.power);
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
    for (const f of list) {
      f.y = Math.max(FIELD_TOP, Math.min(FIELD_BOTTOM, f.y));
      f.x = Math.max(12, Math.min(468, f.x));
    }
  }

  private overtime(): void {
    if (this.tick === OVERTIME_TICK) this.events.push({ k: "overtime" });
    const percent = 2 + (this.tick - OVERTIME_TICK) / 25;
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

  // The winner's units still standing: the loser takes this much extra damage.
  survivorStars(): number {
    if (this.winner === null) return 0;
    return this.fighters.reduce((n, f) => (f.side === this.winner && f.alive ? n + 1 : n), 0);
  }
}

export interface BattleResult {
  winner: 0 | 1;
  ticks: number;
  survivors: number;
}

export function simulate(left: Team, right: Team, seed: number): BattleResult {
  const battle = new Battle(left, right, seed);
  while (!battle.over) battle.step();
  return { winner: battle.winner as 0 | 1, ticks: battle.tick, survivors: battle.survivorStars() };
}

// Damage dealt and kills per fighter over a whole fight, replayed from the same teams and seed.
export function fightStats(left: Team, right: Team, seed: number): { side: 0 | 1; id: string; damage: number; kills: number }[] {
  const battle = new Battle(left, right, seed);
  const out = battle.fighters.map((f) => ({ side: f.side, id: f.def.id, damage: 0, kills: 0 }));
  let guard = 0;
  while (!battle.over && guard++ < LAST_TICK + 10) {
    for (const e of battle.step()) {
      if (e.k === "hit" && e.by >= 0 && out[e.by]) out[e.by].damage += e.n;
      if (e.k === "die" && e.by >= 0 && out[e.by]) out[e.by].kills++;
    }
  }
  return out;
}
