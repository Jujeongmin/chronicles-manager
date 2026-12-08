import { useState } from "react";
import { sfx } from "../game/audio/sfx";
import { errorText, t, type TextKey } from "../game/i18n";
import { ATTENDANCE, MISSION_DEFS, MISSION_REWARD, missionDone, type MissionKey } from "../game/rules/daily";
import type { ChestRoll } from "../game/rules/economy";
import type { Profile } from "../game/rules/service";
import { errorCode, type AccountsApi } from "../net/client";
import { Crystals, Gold, Icon } from "./Content";
import { adsOffered, ChestResult, watchAndClaim } from "./ShopPanel";

const MISSION_TEXT: Record<MissionKey, TextKey> = {
  rankedPlay: "missionRankedPlay",
  rankedWin: "missionRankedWin",
  expClear: "missionExpClear",
  playAny: "missionPlayAny",
  chestOpen: "missionChestOpen",
  grow: "missionGrow",
};

// Something on the daily panel is there to take (the title's badge).
export function dailyReady(p: Profile): boolean {
  return p.attendance.ready || p.missions.some((m) => !m.claimed && missionDone(m));
}

// Today's attendance (seven days, by days claimed) and the three daily missions.
export function DailyPanel({ api, profile, onProfile, onClose }: { api: AccountsApi; profile: Profile; onProfile(p: Profile): void; onClose(): void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [rolls, setRolls] = useState<{ rolls: ChestRoll[]; fresh: string[] } | null>(null);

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
  const attend = () =>
    run(async () => {
      const got = await api.claimAttendance();
      onProfile(got.profile);
      if (got.rolls.length > 0) setRolls({ rolls: got.rolls, fresh: got.profile.owned.filter((id) => !profile.owned.includes(id)) });
      sfx.play("buy");
    });
  const claim = (i: number) =>
    run(async () => {
      onProfile(await api.claimMission(i));
      sfx.play("buy");
    });
  const reroll = (i: number) =>
    run(async () => {
      const got = await watchAndClaim(api, "missionReroll", i);
      if (typeof got === "string") setNote(got);
      else onProfile(got);
    });

  const { step, ready } = profile.attendance;
  const canReroll = adsOffered(api) && profile.adsLeft.missionReroll > 0;

  return (
    <div className="modal">
      <div className="panel wide daily-panel">
        <div className="shop-head">
          <h2>{t("dailyTitle")}</h2>
          <Gold amount={profile.gold} />
          <Crystals amount={profile.crystals} />
        </div>
        <p className="sub">{note || t("dailyHint")}</p>

        <h3>{t("attendTitle")}</h3>
        <div className="attend-days">
          {ATTENDANCE.map((r, i) => {
            // Days before `step` were taken in this cycle; `step` is today's (or tomorrow's, once taken).
            const state = i < step ? "taken" : i === step && ready ? "today" : "later";
            return (
              <div key={i} className={`attend-day ${state}${i === ATTENDANCE.length - 1 ? " last" : ""}`}>
                <span className="attend-n">{t("attendDay").replace("{n}", String(i + 1))}</span>
                {r.chest ? <Icon name="chest_normal" className="attend-icon" /> : r.crystals ? <Icon name="crystal" className="attend-icon" /> : <Icon name="gold_pile" className="attend-icon" />}
                <span className="attend-what">{r.chest ? t("chestNormal") : r.crystals ? <Crystals amount={r.crystals} /> : <Gold amount={r.gold ?? 0} />}</span>
                {state === "taken" && <span className="attend-check" aria-hidden>✓</span>}
              </div>
            );
          })}
        </div>
        <div className="row">
          <button className="btn gold" disabled={busy || !ready} onClick={() => void attend()}>{ready ? t("attendClaim") : t("attendDone")}</button>
        </div>

        <h3>{t("missionTitle")}</h3>
        <div className="missions">
          {profile.missions.map((m, i) => {
            const target = MISSION_DEFS[m.key].target;
            const done = missionDone(m);
            return (
              <div key={`${m.key}-${i}`} className={`mission${m.claimed ? " claimed" : done ? " done" : ""}`}>
                <div className="mission-text">
                  <b>{t(MISSION_TEXT[m.key])}</b>
                  <div className="mission-bar"><i style={{ width: `${(m.n / target) * 100}%` }} /></div>
                  <span className="mission-n">{m.n}/{target}</span>
                </div>
                <span className="mission-reward"><Gold amount={MISSION_REWARD.gold} /><Crystals amount={MISSION_REWARD.crystals} /></span>
                {m.claimed ? (
                  <span className="mission-state">{t("missionClaimedLabel")}</span>
                ) : (
                  <button className="btn gold small" disabled={busy || !done} onClick={() => void claim(i)}>{t("missionClaim")}</button>
                )}
                {!m.claimed && !done && canReroll && (
                  <button className="btn small ad-btn" disabled={busy} onClick={() => void reroll(i)} title={t("missionReroll")}>↻</button>
                )}
              </div>
            );
          })}
        </div>
        <div className="row"><button className="btn" onClick={onClose}>{t("close")}</button></div>
      </div>
      {rolls && <ChestResult rolls={rolls.rolls} fresh={rolls.fresh} onDone={() => setRolls(null)} />}
    </div>
  );
}
