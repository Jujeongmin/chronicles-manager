import { useEffect, useState } from "react";
import { sfx } from "../game/audio/sfx";
import { errorText, t, unitName, type TextKey } from "../game/i18n";
import { CHESTS, chestOdds, PREMIUM_BUNDLE, PREMIUM_PITY, type AdKind, type ChestKind, type ChestRoll, type ProductId } from "../game/rules/economy";
import type { Profile } from "../game/rules/service";
import { AD_PLACEMENTS, adsAvailable, watchAd } from "../net/ads";
import { errorCode, type AccountsApi } from "../net/client";
import { buyProduct, onShopClose, watchShop, type ShopOffer } from "../net/vxshop";
import { Crystals, Gold, Icon, Shards } from "./Content";
import { Portrait } from "./Portrait";

// Shows a rewarded ad and, watched to the end, has the server pay it. Answers the new profile, or a
// text to show (why nothing was paid). Call only from a click.
export async function watchAndClaim(api: AccountsApi, kind: AdKind, ref: string | number): Promise<Profile | string> {
  const seen = await watchAd(AD_PLACEMENTS[kind]);
  if (!seen.ok) return seen.reason === "busy" ? t("adBusy") : seen.reason === "skipped" ? t("adSkipped") : errorText("offline");
  try {
    return await api.claimAd(kind, ref, seen.requestId);
  } catch (e) {
    return errorText(errorCode(e));
  }
}

// Whether rewarded ads can be offered on this screen at all.
export function adsOffered(api: AccountsApi): boolean {
  return !api.offline && adsAvailable();
}

const CHEST_NAME: Record<ChestKind, TextKey> = { free: "chestFree", normal: "chestNormal", premium: "chestPremium" };
const PRODUCT_NAME: Record<ProductId, TextKey> = { crystal_s: "productCrystalS", crystal_m: "productCrystalM", crystal_l: "productCrystalL", first_pack: "productFirstPack" };

function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

// What the chests just opened paid, summed.
export function ChestResult({ rolls, fresh, onDone }: { rolls: ChestRoll[]; fresh: string[]; onDone(): void }) {
  const gold = rolls.reduce((a, r) => a + r.gold, 0);
  const shards: Record<string, number> = {};
  for (const r of rolls) for (const [id, n] of Object.entries(r.shards)) shards[id] = (shards[id] ?? 0) + n;
  // Unlocked whole by a premium chest, or by shards reaching the count.
  const unlocked = fresh;
  return (
    <div className="modal">
      <div className="panel chest-result">
        <h2>{t("chestGot")}</h2>
        {unlocked.map((id) => (
          <div key={id} className="chest-unlock">
            <Portrait id={id} width={72} height={64} scale={1} bust />
            <b>{t("unlockedWord")}</b>
            <span>{unitName(id)}</span>
          </div>
        ))}
        {gold > 0 && <div className="chest-gold"><Gold amount={gold} /></div>}
        <div className="chest-shards">
          {Object.entries(shards).sort((a, b) => b[1] - a[1]).map(([id, n]) => (
            <span key={id} className="chest-shard">
              <Portrait id={id} width={56} height={50} scale={1} bust />
              <span>{unitName(id)}</span>
              <Shards amount={n} />
            </span>
          ))}
        </div>
        <div className="row"><button className="btn gold" onClick={onDone}>{t("close")}</button></div>
      </div>
    </div>
  );
}

// The odds of each chest, made from the same numbers the chests are rolled with.
function OddsPanel({ pity, onClose }: { pity: number; onClose(): void }) {
  const row = (kind: ChestKind) => (
    <div key={kind} className="odds-chest">
      <h3>{t(CHEST_NAME[kind])}</h3>
      <table className="odds-table">
        <tbody>
          {chestOdds(kind).map((o) => {
            const label: Record<typeof o.key, TextKey> = { gold: "oddsGold", shards: "oddsShards", targetShare: "oddsTarget", randomShare: "oddsRandom", unlock: "oddsUnlock", pity: "oddsPity" };
            const value = o.key === "gold" || o.key === "shards"
              ? `${o.min}~${o.max} · ${t("oddsAlways")}`
              : o.key === "pity" ? `${o.max} (${t("oddsPityNow")} ${pity})` : `${Math.round(o.chance * 1000) / 10}%`;
            return <tr key={o.key}><td>{t(label[o.key])}</td><td>{value}</td></tr>;
          })}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="modal">
      <div className="panel odds-panel">
        <h2>{t("oddsTitle")}</h2>
        {(["free", "normal", "premium"] as ChestKind[]).map(row)}
        <div className="row"><button className="btn" onClick={onClose}>{t("close")}</button></div>
      </div>
    </div>
  );
}

// Chests (free, gold, crystals), their odds, and crystals from the VX Shop.
export function ShopPanel({ api, profile, onProfile, onClose }: { api: AccountsApi; profile: Profile; onProfile(p: Profile): void; onClose(): void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [rolls, setRolls] = useState<{ rolls: ChestRoll[]; fresh: string[] } | null>(null);
  const [odds, setOdds] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [offers, setOffers] = useState<Record<ProductId, ShopOffer | null> | null>(null);
  const online = !api.offline;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!online) return;
    const stopWatch = watchShop(setOffers);
    // Paid on the server; read the profile again when the payment window closes.
    const stopClose = onShopClose(() => {
      void api.profile().then(onProfile, () => undefined);
    });
    return () => {
      stopWatch();
      stopClose();
    };
  }, [online, api, onProfile]);

  const run = async (act: () => Promise<void>) => {
    setBusy(true);
    setNote("");
    try {
      await act();
    } catch (e) {
      setNote(errorText(errorCode(e)));
      sfx.play("error");
    } finally {
      setBusy(false);
    }
  };
  const open = (kind: ChestKind, bundle = false) =>
    run(async () => {
      const got = await api.openChest(kind, bundle);
      onProfile(got.profile);
      setRolls({ rolls: got.rolls, fresh: got.profile.owned.filter((id) => !profile.owned.includes(id)) });
      sfx.play("buy");
    });
  const skip = () =>
    run(async () => {
      const got = await watchAndClaim(api, "chestSkip", "");
      if (typeof got === "string") setNote(got);
      else {
        onProfile(got);
        setNote(t("adDone"));
      }
    });

  const free = profile.freeChest;
  // The profile's chest count was taken when it was read; count the timer on from there.
  const freeReady = free.ready > 0 || (free.nextAt > 0 && now >= free.nextAt);
  const premium = CHESTS.premium.price.crystals ?? 0;
  const normal = CHESTS.normal.price.gold ?? 0;
  const showAds = adsOffered(api) && !freeReady && profile.adsLeft.chestSkip > 0;

  return (
    <div className="modal">
      <div className="panel wide store-panel">
        <div className="shop-head">
          <h2>{t("storeTitle")}</h2>
          <Gold amount={profile.gold} />
          <Crystals amount={profile.crystals} />
          <button className="btn tiny" onClick={() => setOdds(true)}>{t("oddsTitle")}</button>
        </div>
        <p className="sub">{note || (online ? t("targetHint") : t("offlineStore"))}</p>
        <div className="store-chests">
          <div className="store-chest free">
            <Icon name="chest_free" className="chest-icon" />
            <b>{t("chestFree")}</b>
            <span className="store-sub">{freeReady ? `${t("chestReady")} ${Math.max(1, free.ready)}` : `${t("chestNext")} ${clock(free.nextAt - now)}`}</span>
            <button className="btn gold small" disabled={busy || !freeReady} onClick={() => void open("free")}>{t("chestOpen")}</button>
            {showAds && (
              <button className="btn small ad-btn" disabled={busy} onClick={() => void skip()}>
                {t("adChestSkip")} <em>({profile.adsLeft.chestSkip})</em>
              </button>
            )}
          </div>
          <div className="store-chest normal">
            <Icon name="chest_normal" className="chest-icon" />
            <b>{t("chestNormal")}</b>
            <span className="store-sub"><Shards amount={CHESTS.normal.shards[0]} />~{CHESTS.normal.shards[1]}</span>
            <button className="btn gold small" disabled={busy || profile.gold < normal} onClick={() => void open("normal")}>
              {t("chestOpen")} <Gold amount={normal} />
            </button>
          </div>
          <div className="store-chest premium">
            <Icon name="chest_premium" className="chest-icon" />
            <b>{t("chestPremium")}</b>
            <span className="store-sub"><Shards amount={CHESTS.premium.shards[0]} />~{CHESTS.premium.shards[1]} · {t("oddsPityNow")} {profile.pity}/{PREMIUM_PITY}</span>
            <button className="btn gold small" disabled={busy || profile.crystals < premium} onClick={() => void open("premium")}>
              {t("chestOpen")} <Crystals amount={premium} />
            </button>
            <button className="btn gold small" disabled={busy || profile.crystals < PREMIUM_BUNDLE.crystals} onClick={() => void open("premium", true)}>
              {t("chestBundle")} <Crystals amount={PREMIUM_BUNDLE.crystals} />
            </button>
          </div>
        </div>
        {online && (
          <div className="store-vx">
            <h3>{t("vxTitle")}</h3>
            <div className="store-products">
              {(Object.keys(PRODUCT_NAME) as ProductId[]).filter((id) => !(id === "first_pack" && profile.firstPack)).map((id) => {
                const offer = offers?.[id] ?? null;
                return (
                  <button key={id} className={`btn store-product${id === "first_pack" ? " first" : ""}`} disabled={busy || !offer || !offer.purchasable} onClick={() => buyProduct(id)}>
                    <span>{t(PRODUCT_NAME[id])}</span>
                    <b>{offer ? `${offer.price.toLocaleString()} ${t("vxPrice")}` : t("vxUnavailable")}</b>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="row"><button className="btn" onClick={onClose}>{t("close")}</button></div>
      </div>
      {rolls && <ChestResult rolls={rolls.rolls} fresh={rolls.fresh} onDone={() => setRolls(null)} />}
      {odds && <OddsPanel pity={profile.pity} onClose={() => setOdds(false)} />}
    </div>
  );
}
