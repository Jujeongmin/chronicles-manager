// The roster: Nine Chronicles monsters by origin, and its heroes as the rare top tier. Every unit has
// two traits, an origin and a class; teams that field enough of either get its bonus.

export type Origin = "boar" | "fox" | "lizard" | "ogre" | "ghost" | "jelly" | "scarecrow" | "hero";
export type UnitClass = "warrior" | "guardian" | "ranger" | "mage" | "assassin" | "mystic";
export type Trait = Origin | UnitClass;
export type Shot = "arrow" | "orb";
export type Cost = 1 | 2 | 3 | 4 | 5;

export type Skill =
  | { kind: "strike"; power: number }
  | { kind: "cleave"; power: number; radius: number }
  | { kind: "volley"; power: number; shots: number }
  | { kind: "heal"; power: number }
  | { kind: "shield"; percent: number }
  | { kind: "leap"; power: number }
  | { kind: "stun"; power: number; ticks: number }
  | { kind: "rally"; percent: number; ticks: number };

export interface UnitDef {
  id: string;
  origin: Origin;
  cls: UnitClass;
  cost: Cost;
  hp: number;
  atk: number;
  // Sim ticks between attacks (20 ticks a second).
  interval: number;
  // In game pixels. Above MELEE_REACH the unit fires a projectile.
  range: number;
  mana: number;
  // Mana already there when the fight starts.
  startMana: number;
  armor: number;
  skill: Skill;
  shot?: Shot;
}

export const MELEE_REACH = 80;

// Trait levels: how many distinct units of the trait a team needs for each step.
// Steps a team of four champions can actually reach, given how many of each the champion pool holds:
// most origins have two champions, jelly three, hero five; classes have two to four.
export const TRAIT_STEPS: Record<Trait, number[]> = {
  boar: [2],
  fox: [2],
  lizard: [2],
  ogre: [2],
  ghost: [2],
  jelly: [2, 3],
  scarecrow: [2],
  hero: [1, 2, 3],
  warrior: [2, 4],
  guardian: [2, 4],
  ranger: [2, 3],
  mage: [2, 3],
  assassin: [2, 4],
  mystic: [2],
};

export const ORIGINS: Origin[] = ["boar", "fox", "lizard", "ogre", "ghost", "jelly", "scarecrow", "hero"];
export const CLASSES: UnitClass[] = ["warrior", "guardian", "ranger", "mage", "assassin", "mystic"];

const M = 36; // melee reach

function u(id: string, origin: Origin, cls: UnitClass, cost: Cost, hp: number, atk: number, interval: number, range: number, mana: number, startMana: number, armor: number, skill: Skill, shot?: Shot): UnitDef {
  return { id, origin, cls, cost, hp, atk, interval, range, mana, startMana, armor, skill, shot };
}

export const UNITS: UnitDef[] = [
  // Boar: sturdy brawlers.
  u("boar_club", "boar", "guardian", 1, 620, 42, 26, M, 80, 20, 30, { kind: "shield", percent: 25 }),
  u("boar_spiked_club", "boar", "warrior", 1, 560, 52, 26, M, 70, 0, 20, { kind: "strike", power: 190 }),
  u("boar_hammer", "boar", "guardian", 2, 700, 56, 30, M, 100, 30, 35, { kind: "stun", power: 140, ticks: 22 }),
  u("boar_gauntlet", "boar", "warrior", 2, 660, 64, 22, M, 80, 0, 25, { kind: "strike", power: 220 }),
  u("boar_undead_mage", "boar", "mage", 2, 470, 58, 30, 150, 80, 20, 15, { kind: "cleave", power: 190, radius: 62 }, "orb"),
  u("boar_demon_mace", "boar", "warrior", 3, 860, 82, 26, M, 90, 20, 30, { kind: "cleave", power: 200, radius: 56 }),
  u("boar_chief", "boar", "guardian", 4, 1300, 92, 28, M, 100, 40, 45, { kind: "rally", percent: 35, ticks: 100 }),

  // Fox: quick blades.
  u("fox_warrior_sword", "fox", "warrior", 1, 500, 56, 24, M, 70, 0, 20, { kind: "strike", power: 200 }),
  u("fox_warrior_daggers", "fox", "assassin", 1, 440, 46, 16, M, 80, 0, 15, { kind: "leap", power: 180 }),
  u("fox_warrior_lantern", "fox", "mage", 2, 440, 60, 28, 140, 80, 20, 15, { kind: "volley", power: 100, shots: 3 }, "orb"),
  u("fox_warrior_twinblade", "fox", "assassin", 2, 520, 62, 18, M, 80, 10, 20, { kind: "leap", power: 210 }),
  u("fox_warrior_hookaxe", "fox", "warrior", 3, 780, 86, 22, M, 80, 0, 25, { kind: "strike", power: 260 }),
  u("fox_warrior_chief", "fox", "assassin", 4, 1000, 118, 20, M, 80, 20, 30, { kind: "leap", power: 300 }),

  // Lizard: relentless.
  u("lizard_warrior_shield", "lizard", "guardian", 1, 640, 38, 26, M, 70, 20, 35, { kind: "shield", percent: 30 }),
  u("lizard_warrior_spear", "lizard", "warrior", 1, 520, 52, 24, 56, 70, 0, 20, { kind: "strike", power: 180 }),
  u("lizard_warrior_scimitar", "lizard", "assassin", 2, 540, 60, 18, M, 80, 10, 20, { kind: "leap", power: 200 }),
  u("lizard_warrior_flame_scythe", "lizard", "warrior", 2, 700, 70, 24, M + 8, 80, 0, 25, { kind: "cleave", power: 180, radius: 56 }),
  u("lizard_warrior_horned", "lizard", "guardian", 3, 950, 72, 26, M, 90, 40, 45, { kind: "stun", power: 160, ticks: 24 }),
  u("lizard_warrior_inferno", "lizard", "warrior", 4, 1150, 104, 20, M + 8, 90, 20, 30, { kind: "cleave", power: 260, radius: 74 }),

  // Ogre: heavy hitters.
  u("ogre_club", "ogre", "warrior", 1, 580, 60, 32, M, 80, 0, 20, { kind: "strike", power: 200 }),
  u("ogre_archer", "ogre", "ranger", 1, 420, 56, 28, 165, 90, 0, 10, { kind: "volley", power: 85, shots: 3 }, "arrow"),
  u("ogre_bomber", "ogre", "ranger", 2, 480, 66, 30, 160, 80, 0, 15, { kind: "cleave", power: 170, radius: 60 }, "orb"),
  u("ogre_greatsword", "ogre", "warrior", 3, 900, 92, 30, M + 6, 90, 20, 30, { kind: "cleave", power: 210, radius: 62 }),
  u("ogre_witch", "ogre", "mage", 3, 560, 72, 30, 145, 90, 30, 20, { kind: "stun", power: 190, ticks: 28 }, "orb"),
  u("ogre_chief", "ogre", "guardian", 4, 1500, 108, 34, M + 6, 100, 30, 45, { kind: "cleave", power: 240, radius: 82 }),

  // Ghost knights: undying.
  u("ghost_knight_sword", "ghost", "warrior", 1, 520, 54, 24, M, 70, 0, 20, { kind: "strike", power: 180 }),
  u("ghost_knight_dagger", "ghost", "assassin", 1, 450, 50, 20, M, 80, 0, 15, { kind: "leap", power: 170 }),
  u("ghost_knight_wisp", "ghost", "mage", 2, 440, 56, 28, 140, 70, 20, 15, { kind: "strike", power: 260 }, "orb"),
  u("ghost_knight_lancer", "ghost", "guardian", 2, 760, 64, 26, 60, 90, 30, 35, { kind: "stun", power: 170, ticks: 18 }),
  u("ghost_knight_greatsword", "ghost", "warrior", 3, 880, 88, 26, M + 6, 90, 10, 30, { kind: "cleave", power: 210, radius: 60 }),
  u("ghost_knight_rider", "ghost", "assassin", 4, 1200, 108, 22, M + 8, 90, 20, 30, { kind: "leap", power: 270 }),

  // Jelly spirits: menders and casters.
  u("jelly_spirit_leaf", "jelly", "mystic", 1, 420, 36, 28, 130, 70, 20, 10, { kind: "heal", power: 220 }, "orb"),
  u("jelly_spirit_warrior", "jelly", "guardian", 1, 600, 46, 24, M, 70, 10, 30, { kind: "shield", percent: 28 }),
  u("jelly_spirit_ice_plant", "jelly", "ranger", 2, 460, 58, 26, 150, 80, 10, 15, { kind: "stun", power: 150, ticks: 20 }, "orb"),
  u("jelly_spirit_priestess", "jelly", "mystic", 2, 500, 44, 30, 140, 70, 20, 15, { kind: "heal", power: 300 }, "orb"),
  u("jelly_spirit_wolf_warrior", "jelly", "assassin", 3, 760, 84, 20, M, 80, 10, 25, { kind: "leap", power: 240 }),
  u("jelly_spirit_crystal_golem", "jelly", "guardian", 4, 1550, 80, 32, M + 4, 90, 40, 50, { kind: "shield", percent: 45 }),

  // Scarecrows: tricksters of the frozen fields.
  u("scarecrow_doll", "scarecrow", "ranger", 1, 420, 52, 26, 150, 80, 0, 10, { kind: "volley", power: 80, shots: 3 }, "orb"),
  u("scarecrow_duelist", "scarecrow", "assassin", 2, 520, 64, 18, M, 80, 10, 20, { kind: "leap", power: 210 }),
  u("scarecrow_ice_swordsman", "scarecrow", "warrior", 2, 640, 66, 24, M, 80, 0, 25, { kind: "stun", power: 160, ticks: 16 }),
  u("scarecrow_ice_warrior", "scarecrow", "guardian", 3, 960, 70, 28, M, 90, 30, 45, { kind: "shield", percent: 35 }),
  u("scarecrow_yeti", "scarecrow", "warrior", 3, 1000, 84, 30, M + 6, 100, 20, 35, { kind: "cleave", power: 220, radius: 66 }),
  u("scarecrow_dark_witch", "scarecrow", "mage", 4, 820, 96, 28, 150, 90, 30, 25, { kind: "volley", power: 140, shots: 5 }, "orb"),

  // Heroes of Nine Chronicles: one of a kind.
  u("valkyrie", "hero", "warrior", 5, 1500, 140, 20, M + 8, 90, 20, 40, { kind: "cleave", power: 300, radius: 80 }),
  u("white_lion_knight", "hero", "guardian", 5, 2000, 110, 26, M + 6, 100, 40, 60, { kind: "rally", percent: 45, ticks: 120 }),
  u("sea_god_ran", "hero", "mage", 5, 1100, 120, 26, 160, 100, 40, 30, { kind: "volley", power: 180, shots: 6 }, "orb"),
  u("hela_phantom", "hero", "assassin", 5, 1300, 150, 18, M + 6, 80, 20, 35, { kind: "leap", power: 360 }),
  u("verdandi", "hero", "mystic", 5, 1150, 90, 26, 150, 80, 30, 30, { kind: "heal", power: 420 }, "orb"),
  u("wing_knight", "hero", "ranger", 5, 1200, 130, 22, 170, 90, 20, 30, { kind: "stun", power: 260, ticks: 30 }, "arrow"),
];

const BY_ID = new Map(UNITS.map((d) => [d.id, d]));

export function unitDef(id: string): UnitDef | undefined {
  return BY_ID.get(id);
}

export const STAR_POWER = [0, 1, 1.8, 3.2];

// Copies of each unit in the shared pool, by cost.
export const POOL_COPIES: Record<Cost, number> = { 1: 18, 2: 15, 3: 12, 4: 9, 5: 6 };

// What a unit sells for: its cost per copy it took, a little less once upgraded.
export function sellValue(cost: Cost, star: number): number {
  const copies = star >= 3 ? 9 : star === 2 ? 3 : 1;
  return Math.max(1, cost * copies - (star > 1 && cost > 1 ? 1 : 0));
}
