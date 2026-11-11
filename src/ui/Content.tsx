import { useState } from "react";
import { sfx } from "../game/audio/sfx";
import { errorText, t, traitName, unitName } from "../game/i18n";
import { CHAMPIONS, STARTER_CHAMPIONS } from "../game/rules/match";
import { championPrice, masteryLevel, MASTERY_MAX, MASTERY_STEPS, type Profile } from "../game/rules/service";
import { unitDef } from "../game/rules/units";
import type { AccountsApi } from "../net/client";
import { errorCode } from "../net/client";
import { Emblem } from "./Emblem";
import { Portrait } from "./Portrait";

// Mastery as stars (filled up to the level); a mastered champion's stars are gold.
export function MasteryStars({ xp, size = 7 }: { xp: number; size?: number }) {
  const level = masteryLevel(xp);
  if (level === 0) return null;
  return (
    <span className={`mstars${level >= MASTERY_MAX ? " master" : ""}`} aria-label={`${t("masteryWord")} ${level}`}>
      {Array.from({ length: level }, (_, i) => <i key={i} style={{ width: size, height: size }} />)}
    </span>
  );
}

// A small gold coin and an amount.
export function Gold({ amount }: { amount: number }) {
  return (
    <span className="gold-amount">
      <i className="coin" />
      {amount.toLocaleString()}
    </span>
  );
}

// Every champion: owned ones with their mastery, the others with their price to buy.
export function ChampionsPanel({ api, profile, onBought, onClose }: { api: AccountsApi; profile: Profile; onBought(p: Profile): void; onClose(): void }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const owned = new Set(profile.owned);
  const buy = async (id: string) => {
    setBusy(id);
    setError("");
    try {
      onBought(await api.buy(id));
      sfx.play("buy");
    } catch (e) {
      setError(errorText(errorCode(e)));
      sfx.play("error");
    } finally {
      setBusy("");
    }
  };
  // Owned first (most mastered first), then the rest by price.
  const list = CHAMPIONS.slice().sort((a, b) => {
    const oa = owned.has(a) ? 0 : 1;
    const ob = owned.has(b) ? 0 : 1;
    if (oa !== ob) return oa - ob;
    if (oa === 0) return (profile.mastery[b] ?? 0) - (profile.mastery[a] ?? 0);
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
            const xp = profile.mastery[id] ?? 0;
            const level = masteryLevel(xp);
            const next = MASTERY_STEPS[level];
            const price = championPrice(id);
            return (
              <div key={id} className={`shop-card role-${def?.cls ?? ""}${have ? " have" : ""}${level >= MASTERY_MAX ? " master" : ""}`}>
                <span className="shop-art"><Portrait id={id} width={64} height={54} scale={1} /></span>
                <span className="shop-name">{unitName(id)}</span>
                {def && <span className="shop-role"><Emblem trait={def.cls} size={10} />{traitName(def.cls)}</span>}
                {have ? (
                  <span className="shop-mastery">
                    {level >= MASTERY_MAX ? <b className="master-title">{t("masterTitle")}</b> : <MasteryStars xp={xp} />}
                    <span className="mbar"><i style={{ width: `${next ? Math.min(100, (xp / next) * 100) : 100}%` }} /></span>
                    {STARTER_CHAMPIONS.includes(id) && <em className="starter">{t("starterWord")}</em>}
                  </span>
                ) : (
                  <button className="btn gold small shop-buy" disabled={busy !== "" || profile.gold < price} onClick={() => void buy(id)}>
                    <Gold amount={price} />
                  </button>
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
