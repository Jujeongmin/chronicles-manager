import { useState } from "react";
import { sfx } from "../game/audio/sfx";
import { errorText, t, traitName, unitName } from "../game/i18n";
import { levelCost, levelLift, STAR_COST, STAR_MAX, starLift, UNLOCK_SHARDS } from "../game/rules/economy";
import { CHAMP_LEVEL_MAX, CHAMPIONS, STARTER_CHAMPIONS } from "../game/rules/match";
import { championPrice, type Profile } from "../game/rules/service";
import { unitDef } from "../game/rules/units";
import { assetUrl } from "../game/view/assets";
import type { AccountsApi } from "../net/client";
import { errorCode } from "../net/client";
import { Emblem } from "./Emblem";
import { Portrait } from "./Portrait";

// A PixelLab icon from public/assets/icons. The files are 4x pixel art drawn down smoothly by the
// browser, so the pixels stay even at any size and screen scale (nearest-neighbour shrinking drops
// whole rows and looks broken).
export type IconName = "gold" | "gold_pile" | "crystal" | "shard" | "chest_free" | "chest_normal" | "chest_premium";
export function Icon({ name, className }: { name: IconName; className?: string }) {
  return <img className={`icon-img ${className ?? name}`} src={assetUrl(`icons/${name}_v1.png`)} alt="" draggable={false} />;
}

// A champion's level as a small badge ("Lv.3"); gold at the most.
export function ChampLevel({ level }: { level: number }) {
  return <span className={`lv-badge${level >= CHAMP_LEVEL_MAX ? " max" : ""}`}>Lv.{level}</span>;
}

// A small gold coin and an amount.
export function Gold({ amount }: { amount: number }) {
  return (
    <span className="gold-amount">
      <Icon name="gold" className="coin" />
      {amount.toLocaleString()}
    </span>
  );
}

// A crystal and an amount.
export function Crystals({ amount }: { amount: number }) {
  return (
    <span className="crystal-amount">
      <Icon name="crystal" />
      {amount.toLocaleString()}
    </span>
  );
}

// A champion's shards: a small shard mark and the count.
export function Shards({ amount, need }: { amount: number; need?: number }) {
  return (
    <span className={`shard-amount${need !== undefined && amount < need ? " short" : ""}`}>
      <Icon name="shard" />
      {need !== undefined ? `${amount}/${need}` : amount}
    </span>
  );
}

// A champion's stars, filled up to `stars`.
export function Stars({ stars }: { stars: number }) {
  if (stars <= 0) return null;
  return <span className="champ-stars">{"★".repeat(stars)}</span>;
}

// Every champion: owned ones with their level and the price of the next, the others with their price.
export function ChampionsPanel({ api, profile, onBought, onClose }: { api: AccountsApi; profile: Profile; onBought(p: Profile): void; onClose(): void }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const owned = new Set(profile.owned);
  const spend = async (id: string, act: (id: string) => Promise<Profile>) => {
    setBusy(id);
    setError("");
    try {
      onBought(await act(id));
      sfx.play("buy");
    } catch (e) {
      setError(errorText(errorCode(e)));
      sfx.play("error");
    } finally {
      setBusy("");
    }
  };
  // Owned first (highest level first), then the rest by price.
  const list = CHAMPIONS.slice().sort((a, b) => {
    const oa = owned.has(a) ? 0 : 1;
    const ob = owned.has(b) ? 0 : 1;
    if (oa !== ob) return oa - ob;
    if (oa === 0) return (profile.levels[b] ?? 1) - (profile.levels[a] ?? 1);
    return championPrice(a) - championPrice(b);
  });
  return (
    <div className="modal">
      <div className="panel wide shop-panel">
        <div className="shop-head">
          <h2>{t("shopTitle")}</h2>
          <span className="shop-count">{t("ownedCount")} {owned.size}/{CHAMPIONS.length}</span>
          <Gold amount={profile.gold} />
        </div>
        <p className="sub">{error || (api.offline ? t("offlineNote") : t("goldHint"))}</p>
        <div className="shop-grid">
          {list.map((id) => {
            const def = unitDef(id);
            const have = owned.has(id);
            const level = profile.levels[id] ?? 1;
            const stars = profile.stars[id] ?? 0;
            const shards = profile.shards[id] ?? 0;
            const next = levelCost(level);
            const price = championPrice(id);
            const target = profile.shardTarget === id;
            const bonus = Math.round((levelLift(level) * starLift(stars) - 1) * 100);
            return (
              <div key={id} className={`shop-card role-${def?.cls ?? ""}${have ? " have" : ""}${have && level >= CHAMP_LEVEL_MAX ? " master" : ""}${target ? " target" : ""}`}>
                <span className="shop-art"><Portrait id={id} width={64} height={54} scale={1} /></span>
                <span className="shop-name">{unitName(id)}</span>
                {def && <span className="shop-role"><Emblem trait={def.cls} size={10} />{traitName(def.cls)}</span>}
                {STARTER_CHAMPIONS.includes(id) && <em className="starter">{t("starterWord")}</em>}
                <button className={`btn tiny shop-target${target ? " on" : ""}`} disabled={busy !== ""} onClick={() => void spend(id, (c) => api.setShardTarget(target ? "" : c))} title={t("targetHint")} aria-label={t("targetSet")}>
                  {target ? `◉ ${t("targetOn")}` : "◎"}
                </button>
                {have ? (
                  <span className="shop-level">
                    <span className="shop-badges">
                      <ChampLevel level={level} />
                      <Stars stars={stars} />
                      {bonus > 0 && <em className="lv-bonus">+{bonus}%</em>}
                    </span>
                    {next.gold > 0 ? (
                      <button className="btn small shop-up" disabled={busy !== "" || profile.gold < next.gold || shards < next.shards} onClick={() => void spend(id, (c) => api.upgrade(c))} title={t("levelUpHint")}>
                        {t("champUp")} <Gold amount={next.gold} />
                        {next.shards > 0 && <Shards amount={shards} need={next.shards} />}
                      </button>
                    ) : (
                      <b className="lv-max">{t("maxWord")}</b>
                    )}
                    {stars < STAR_MAX ? (
                      <button className="btn small shop-awaken" disabled={busy !== "" || shards < STAR_COST[stars]} onClick={() => void spend(id, (c) => api.awaken(c))} title={t("awakenHint")}>
                        {t("awaken")} <Shards amount={shards} need={STAR_COST[stars]} />
                      </button>
                    ) : (
                      shards > 0 && <Shards amount={shards} />
                    )}
                  </span>
                ) : (
                  <span className="shop-level">
                    <span className="shop-unlock">{t("unlockProgress")} <Shards amount={shards} need={UNLOCK_SHARDS} /></span>
                    <button className="btn gold small shop-buy" disabled={busy !== "" || profile.gold < price} onClick={() => void spend(id, (c) => api.buy(c))}>
                      <Gold amount={price} />
                    </button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <div className="row"><button className="btn" onClick={onClose}>{t("close")}</button></div>
      </div>
    </div>
  );
}
