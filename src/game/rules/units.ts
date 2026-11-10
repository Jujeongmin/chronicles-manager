export type Family = "boar" | "fox" | "lizard" | "ogre" | "ghost" | "jelly";
export type Shot = "arrow" | "orb";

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
  name: string;
  family: Family;
  tier: 1 | 2 | 3;
  hp: number;
  atk: number;
  // Sim ticks between attacks (20 ticks a second).
  interval: number;
  // In game pixels. Above MELEE_REACH the unit fires a projectile.
  range: number;
  mana: number;
  skill: Skill;
  shot?: Shot;
}

export const MELEE_REACH = 80;

export const FAMILIES: Record<Family, { name: string; two: string; four: string }> = {
  boar: { name: "멧돼지", two: "체력 +15%", four: "체력 +35%" },
  fox: { name: "여우", two: "치명타 15%", four: "치명타 35%" },
  lizard: { name: "도마뱀", two: "공격 속도 +15%", four: "공격 속도 +40%" },
  ogre: { name: "오우거", two: "공격력 +15%", four: "공격력 +35%" },
  ghost: { name: "유령기사", two: "흡혈 12%", four: "흡혈 30%" },
  jelly: { name: "젤리정령", two: "마나 획득 +30%", four: "마나 획득 +70%" },
};

const melee = 36;

export const UNITS: UnitDef[] = [
  { id: "boar_club", name: "곤봉 멧돼지", family: "boar", tier: 1, hp: 640, atk: 42, interval: 26, range: melee, mana: 80, skill: { kind: "shield", percent: 25 } },
  { id: "boar_hammer", name: "망치 멧돼지", family: "boar", tier: 1, hp: 540, atk: 56, interval: 30, range: melee, mana: 100, skill: { kind: "stun", power: 130, ticks: 22 } },
  { id: "boar_undead_mage", name: "망자 멧돼지 술사", family: "boar", tier: 2, hp: 470, atk: 62, interval: 30, range: 150, mana: 90, shot: "orb", skill: { kind: "cleave", power: 180, radius: 62 } },
  { id: "boar_chief", name: "멧돼지 족장", family: "boar", tier: 3, hp: 1320, atk: 88, interval: 28, range: melee, mana: 90, skill: { kind: "rally", percent: 30, ticks: 90 } },

  { id: "fox_warrior_sword", name: "여우 검사", family: "fox", tier: 1, hp: 480, atk: 58, interval: 24, range: melee, mana: 70, skill: { kind: "strike", power: 200 } },
  { id: "fox_warrior_daggers", name: "쌍단검 여우", family: "fox", tier: 1, hp: 430, atk: 44, interval: 16, range: melee, mana: 80, skill: { kind: "leap", power: 180 } },
  { id: "fox_warrior_lantern", name: "등불 여우", family: "fox", tier: 2, hp: 420, atk: 66, interval: 28, range: 140, mana: 90, shot: "orb", skill: { kind: "volley", power: 90, shots: 3 } },
  { id: "fox_warrior_chief", name: "여우 족장", family: "fox", tier: 3, hp: 980, atk: 118, interval: 22, range: melee, mana: 80, skill: { kind: "leap", power: 260 } },

  { id: "lizard_warrior_spear", name: "창 도마뱀", family: "lizard", tier: 1, hp: 500, atk: 54, interval: 24, range: 56, mana: 70, skill: { kind: "strike", power: 180 } },
  { id: "lizard_warrior_shield", name: "방패 도마뱀", family: "lizard", tier: 1, hp: 660, atk: 38, interval: 26, range: melee, mana: 70, skill: { kind: "shield", percent: 30 } },
  { id: "lizard_warrior_flame_scythe", name: "화염낫 도마뱀", family: "lizard", tier: 2, hp: 720, atk: 74, interval: 24, range: melee + 8, mana: 80, skill: { kind: "cleave", power: 170, radius: 56 } },
  { id: "lizard_warrior_inferno", name: "업화 도마뱀", family: "lizard", tier: 3, hp: 1100, atk: 100, interval: 20, range: melee + 8, mana: 90, skill: { kind: "cleave", power: 240, radius: 72 } },

  { id: "ogre_club", name: "곤봉 오우거", family: "ogre", tier: 1, hp: 590, atk: 62, interval: 32, range: melee, mana: 80, skill: { kind: "strike", power: 190 } },
  { id: "ogre_archer", name: "궁수 오우거", family: "ogre", tier: 1, hp: 400, atk: 56, interval: 28, range: 165, mana: 90, shot: "arrow", skill: { kind: "volley", power: 80, shots: 3 } },
  { id: "ogre_witch", name: "오우거 마녀", family: "ogre", tier: 2, hp: 440, atk: 60, interval: 30, range: 140, mana: 90, shot: "orb", skill: { kind: "stun", power: 140, ticks: 26 } },
  { id: "ogre_chief", name: "오우거 대족장", family: "ogre", tier: 3, hp: 1500, atk: 110, interval: 34, range: melee + 6, mana: 100, skill: { kind: "cleave", power: 230, radius: 82 } },

  { id: "ghost_knight_sword", name: "유령 검사", family: "ghost", tier: 1, hp: 500, atk: 54, interval: 24, range: melee, mana: 70, skill: { kind: "strike", power: 170 } },
  { id: "ghost_knight_dagger", name: "유령 단검수", family: "ghost", tier: 1, hp: 440, atk: 50, interval: 20, range: melee, mana: 80, skill: { kind: "leap", power: 170 } },
  { id: "ghost_knight_lancer", name: "유령 창기병", family: "ghost", tier: 2, hp: 780, atk: 72, interval: 26, range: 60, mana: 90, skill: { kind: "stun", power: 180, ticks: 18 } },
  { id: "ghost_knight_rider", name: "유령 마상기사", family: "ghost", tier: 3, hp: 1250, atk: 104, interval: 24, range: melee + 8, mana: 90, skill: { kind: "leap", power: 240 } },

  { id: "jelly_spirit_leaf", name: "잎사귀 정령", family: "jelly", tier: 1, hp: 400, atk: 36, interval: 28, range: 130, mana: 70, shot: "orb", skill: { kind: "heal", power: 220 } },
  { id: "jelly_spirit_warrior", name: "젤리 전사", family: "jelly", tier: 1, hp: 570, atk: 48, interval: 24, range: melee, mana: 70, skill: { kind: "shield", percent: 25 } },
  { id: "jelly_spirit_priestess", name: "젤리 사제", family: "jelly", tier: 2, hp: 480, atk: 44, interval: 30, range: 140, mana: 70, shot: "orb", skill: { kind: "heal", power: 300 } },
  { id: "jelly_spirit_crystal_golem", name: "수정 골렘", family: "jelly", tier: 3, hp: 1540, atk: 76, interval: 32, range: melee + 4, mana: 90, skill: { kind: "shield", percent: 40 } },
];

const BY_ID = new Map(UNITS.map((u) => [u.id, u]));

export function unitDef(id: string): UnitDef | undefined {
  return BY_ID.get(id);
}

export const STAR_POWER = [0, 1, 1.8, 3.2];

export function skillText(skill: Skill): string {
  switch (skill.kind) {
    case "strike": return `대상에게 공격력 ${skill.power}% 강타`;
    case "cleave": return `대상 주변 적 모두에게 공격력 ${skill.power}% 피해`;
    case "volley": return `무작위 적에게 공격력 ${skill.power}% 투사체 ${skill.shots}발`;
    case "heal": return `체력이 가장 낮은 아군을 공격력 ${skill.power}% 회복`;
    case "shield": return `최대 체력 ${skill.percent}% 보호막`;
    case "leap": return `가장 먼 적에게 도약해 공격력 ${skill.power}% 피해`;
    case "stun": return `공격력 ${skill.power}% 피해 + ${(skill.ticks / 20).toFixed(1)}초 기절`;
    case "rally": return `아군 전체 공격력 +${skill.percent}% (${(skill.ticks / 20).toFixed(1)}초)`;
  }
}
