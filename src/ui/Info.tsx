import { getLang, itemName, skillText, t, traitName, unitName } from "../game/i18n";
import { SPECIAL_TEXT, STAT_TEXT, itemStats, type ItemStats } from "../game/rules/items";
import { MELEE_REACH, STAR_POWER, unitDef } from "../game/rules/units";
import { itemColor } from "../game/view/FieldView";

function statLines(stats: ItemStats): string[] {
  const ko = getLang() === "ko" ? 0 : 1;
  const out: string[] = [];
  for (const key of Object.keys(STAT_TEXT) as (keyof typeof STAT_TEXT)[]) {
    const n = stats[key];
    if (n) out.push(STAT_TEXT[key][ko].replace("{n}", String(n)));
  }
  if (stats.special) out.push(SPECIAL_TEXT[stats.special][ko]);
  return out;
}

export function ItemInfo({ id }: { id: string }) {
  return (
    <div className="info">
      <div className="info-head"><i className="swatch" style={{ background: itemColor(id) }} /><b>{itemName(id)}</b></div>
      <div className="info-line">{statLines(itemStats(id)).join(" · ")}</div>
      {!id.includes("+") && <div className="info-sub">{t("itemHint")}</div>}
    </div>
  );
}

export function UnitInfo({ id, star, items }: { id: string; star: number; items: string[] }) {
  const def = unitDef(id);
  if (!def) return null;
  const k = STAR_POWER[star] ?? 1;
  return (
    <div className="info">
      <div className="info-head">
        <b>{unitName(id)}</b>
        {star > 1 && <span className="star">{"★".repeat(star)}</span>}
        <span className="tag">{def.cost}G</span>
        <span className="tag">{traitName(def.origin)}</span>
        <span className="tag">{traitName(def.cls)}</span>
      </div>
      <div className="info-line">
        {t("hp")} {Math.floor(def.hp * k)} · {t("attack")} {Math.floor(def.atk * k)} · {t("armor")} {def.armor} · {t("manaWord")} {def.startMana}/{def.mana} · {def.range > MELEE_REACH ? t("ranged") : t("melee")}
      </div>
      <div className="info-skill">{skillText(def.skill)}</div>
      {items.length > 0 && <div className="info-sub">{items.map(itemName).join(", ")}</div>}
    </div>
  );
}
