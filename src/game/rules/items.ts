// Items: six components dropped by monster rounds; any two on one unit become a finished item.

export type Component = "sword" | "bow" | "rod" | "tear" | "vest" | "belt";
export const COMPONENTS: Component[] = ["sword", "bow", "rod", "tear", "vest", "belt"];

export type Special = "revive" | "thorns" | "focus" | "giantSlayer" | "chill" | "burn" | "manaFlow" | "ward" | "mending" | "regen";

export interface ItemStats {
  atkPct?: number;
  speedPct?: number;
  power?: number; // skill power, percent
  mana?: number; // starting mana
  armor?: number;
  hp?: number;
  crit?: number; // percent
  lifesteal?: number; // percent
  special?: Special;
}

const BASE: Record<Component, ItemStats> = {
  sword: { atkPct: 12 },
  bow: { speedPct: 12 },
  rod: { power: 15 },
  tear: { mana: 15 },
  vest: { armor: 20 },
  belt: { hp: 150 },
};

// Finished items, keyed by their two components in alphabetical order.
const FINISHED: Record<string, ItemStats> = {
  "sword+sword": { atkPct: 40, crit: 20 },
  "bow+sword": { atkPct: 20, speedPct: 25 },
  "rod+sword": { atkPct: 15, power: 20, lifesteal: 25 },
  "sword+tear": { atkPct: 15, mana: 15, special: "focus" },
  "sword+vest": { atkPct: 15, armor: 25, special: "revive" },
  "belt+sword": { atkPct: 15, hp: 150, special: "giantSlayer" },
  "bow+bow": { speedPct: 45 },
  "bow+rod": { speedPct: 20, power: 25 },
  "bow+tear": { speedPct: 20, mana: 20 },
  "bow+vest": { speedPct: 15, armor: 35, special: "thorns" },
  "belt+bow": { speedPct: 20, hp: 200, special: "regen" },
  "rod+rod": { power: 60 },
  "rod+tear": { power: 25, mana: 30 },
  "rod+vest": { power: 20, armor: 25, special: "chill" },
  "belt+rod": { power: 20, hp: 150, special: "burn" },
  "tear+tear": { mana: 40, special: "manaFlow" },
  "tear+vest": { mana: 15, armor: 30, special: "ward" },
  "belt+tear": { mana: 15, hp: 200, special: "mending" },
  "vest+vest": { armor: 70 },
  "belt+vest": { armor: 30, hp: 250 },
  "belt+belt": { hp: 600 },
};

export function isComponent(id: string): id is Component {
  return (COMPONENTS as string[]).includes(id);
}

export function isItem(id: string): boolean {
  return isComponent(id) || id in FINISHED;
}

export function combine(a: Component, b: Component): string {
  return [a, b].sort().join("+");
}

export function itemStats(id: string): ItemStats {
  return isComponent(id) ? BASE[id] : FINISHED[id] ?? {};
}

export function isFinished(id: string): boolean {
  return id in FINISHED;
}

export const MAX_ITEMS = 3;

// The items on a unit after `item` is given to it, or null if it cannot take it.
export function equip(items: string[], item: string): string[] | null {
  if (!isItem(item)) return null;
  if (isComponent(item)) {
    const open = items.findIndex((it) => isComponent(it));
    if (open >= 0) {
      const next = items.slice();
      next[open] = combine(items[open] as Component, item);
      return next;
    }
  }
  if (items.length >= MAX_ITEMS) return null;
  return [...items, item];
}

export const SPECIAL_TEXT: Record<Special, [string, string]> = {
  revive: ["한 번 쓰러지면 체력 40%로 부활", "Revives once at 40% HP"],
  thorns: ["근접 공격을 받으면 피해의 25% 반사", "Reflects 25% of melee damage taken"],
  focus: ["공격할 때 마나 +8 추가", "+8 mana per attack"],
  giantSlayer: ["최대 체력 1500 이상인 적에게 피해 +40%", "+40% damage to enemies over 1500 max HP"],
  chill: ["공격받은 적의 다음 공격이 늦어짐", "Hits delay the target's next attack"],
  burn: ["공격 시 대상 최대 체력 2% 추가 마법 피해", "Attacks burn for 2% of the target's max HP"],
  manaFlow: ["마나 획득 +30%", "+30% mana gain"],
  ward: ["전투 시작 시 최대 체력 25% 보호막", "Starts with a 25% max HP shield"],
  mending: ["스킬을 쓸 때 최대 체력 15% 회복", "Heals 15% max HP on cast"],
  regen: ["초당 최대 체력 2% 회복", "Regenerates 2% max HP per second"],
};

export const STAT_TEXT: Record<keyof Omit<ItemStats, "special">, [string, string]> = {
  atkPct: ["공격력 +{n}%", "+{n}% attack"],
  speedPct: ["공격 속도 +{n}%", "+{n}% attack speed"],
  power: ["스킬 위력 +{n}%", "+{n}% skill power"],
  mana: ["시작 마나 +{n}", "+{n} starting mana"],
  armor: ["방어 +{n}", "+{n} armor"],
  hp: ["체력 +{n}", "+{n} HP"],
  crit: ["치명타 +{n}%", "+{n}% crit"],
  lifesteal: ["흡혈 {n}%", "{n}% lifesteal"],
};
