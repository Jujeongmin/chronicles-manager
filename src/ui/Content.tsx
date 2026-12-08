import { useState } from "react";
import { sfx } from "../game/audio/sfx";
import { errorText, t, traitName, unitName } from "../game/i18n";
import { levelLift } from "../game/rules/economy";
import { CHAMP_LEVEL_MAX, CHAMPIONS, STARTER_CHAMPIONS } from "../game/rules/match";
import { championPrice, levelPrice, type Profile } from "../game/rules/service";
import { unitDef } from "../game/rules/units";
import type { AccountsApi } from "../net/client";
import { errorCode } from "../net/client";
import { Emblem } from "./Emblem";
import { Portrait } from "./Portrait";

// A champion's level as a small badge ("Lv.3"); gold at the most.
export function ChampLevel({ level }: { level: number }) {
  return <span className={`lv-badge${level >= CHAMP_LEVEL_MAX ? " max" : ""}`}>Lv.{level}</span>;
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
            const next = levelPrice(level);
            const price = championPrice(id);
            return (
              <div key={id} className={`shop-card role-${def?.cls ?? ""}${have ? " have" : ""}${have && level >= CHAMP_LEVEL_MAX ? " master" : ""}`}>
                <span className="shop-art"><Portrait id={id} width={64} height={54} scale={1} /></span>
                <span className="shop-name">{unitName(id)}</span>
                {def && <span className="shop-role"><Emblem trait={def.cls} size={10} />{traitName(def.cls)}</span>}
                {STARTER_CHAMPIONS.includes(id) && <em className="starter">{t("starterWord")}</em>}
                {have ? (
                  <span className="shop-level">
                    <ChampLevel level={level} />
                    {level > 1 && <em className="lv-bonus">+{Math.round((levelLift(level) - 1) * 100)}%</em>}
                    {next > 0 ? (
                      <button className="btn small shop-up" disabled={busy !== "" || profile.gold < next} onClick={() => void spend(id, (c) => api.upgrade(c))} title={t("levelUpHint")}>
                        {t("champUp")} <Gold amount={next} />
                      </button>
                    ) : (
                      <b className="lv-max">{t("maxWord")}</b>
                    )}
                  </span>
                ) : (
                  <button className="btn gold small shop-buy" disabled={busy !== "" || profile.gold < price} onClick={() => void spend(id, (c) => api.buy(c))}>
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
