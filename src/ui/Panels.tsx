import { useEffect, useState } from "react";
import { errorText, getLang, setLang, t, traitEffect, traitName, type Lang } from "../game/i18n";
import { alive, rankDelta, type MatchState } from "../game/rules/match";
import type { LadderRow, MatchResult, Profile } from "../game/rules/service";
import { CLASSES, ORIGINS, UNITS, TRAIT_STEPS } from "../game/rules/units";
import type { AccountsApi } from "../net/client";
import { errorCode } from "../net/client";
import { FitName } from "./FitName";

export function LadderPanel({ api, profile, onEditName, onClose }: { api: AccountsApi; profile: Profile | null; onEditName(): void; onClose(): void }) {
  const [rows, setRows] = useState<LadderRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    api.ladder().then(
      (r) => {
        if (live) setRows(r);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [api]);
  return (
    <div className="modal">
      <div className="panel wide">
        <h2>{t("seasonRanking")}</h2>
        {api.offline && <p className="sub">{t("offlineNote")}</p>}
        <div className="ladder">
          {failed && <p>{t("failed")}</p>}
          {rows === null && !failed && <p>{t("loading")}</p>}
          {rows?.length === 0 && <p>{t("noRecords")}</p>}
          {rows?.map((r, i) => (
            <div key={i} className={`ladder-row${r.mine ? " mine" : ""}`}>
              <span className="pos">{i + 1}</span>
              <span className="name">{r.name}</span>
              <span>{r.bestPlace > 0 ? `${t("bestPlace")} #${r.bestPlace}` : ""}</span>
              <b>{r.rating}</b>
            </div>
          ))}
        </div>
        {profile && (
          <div className="ladder-me">
            <span>{t("nickname")}: <b>{profile.name}</b></span>
            <button className="btn small" onClick={onEditName}>{t("editName")}</button>
          </div>
        )}
        <div className="row"><button className="btn" onClick={onClose}>{t("close")}</button></div>
      </div>
    </div>
  );
}

export function HelpPanel({ onClose, onTutorial }: { onClose(): void; onTutorial(): void }) {
  const ko = getLang() === "ko";
  const lines = ko
    ? [
        "4명이 같은 방에서 동시에 진행합니다. 빈자리는 봇이 채웁니다.",
        "정비 시간(30초)에 카드를 사서 유닛을 보드에 놓습니다. 출전 인원은 레벨만큼입니다.",
        "같은 유닛 3개 → 2성, 2성 3개 → 3성. 골드 10마다 이자 1(최대 5), 연승·연패 보너스도 있습니다.",
        "전투는 자동입니다. 지면 남은 적 유닛 수만큼 체력을 잃고, 체력이 0이 되면 탈락합니다.",
        "몬스터 습격 라운드에서 아이템 재료를 얻습니다. 재료 2개를 한 유닛에 주면 완성 아이템이 됩니다.",
        "최후의 1인까지 남으면 승리! 순위에 따라 랭크 점수가 오르내립니다.",
      ]
    : [
        "Four players play live in one room; bots fill empty seats.",
        "In each 30s shopping phase, buy cards and place units. You field as many units as your level.",
        "Three of a kind become ★2, three ★2 become ★3. 1 interest per 10 gold (max 5), plus streak bonuses.",
        "Fights are automatic. Lose and you lose HP for each enemy left standing; at 0 HP you are out.",
        "Monster rounds drop item parts. Two parts on one unit make a finished item.",
        "Be the last one standing! Your place moves your rank points.",
      ];
  return (
    <div className="modal">
      <div className="panel wide">
        <h2>{t("howTo")}</h2>
        <ul className="help">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        <div className="fam-grid">
          {[...ORIGINS, ...CLASSES].map((tr) => (
            <div key={tr}><b>{traitName(tr)}</b> ({TRAIT_STEPS[tr].join("/")}) {traitEffect(tr)}</div>
          ))}
        </div>
        <p className="sub">{UNITS.length} {ko ? "종의 유닛" : "units"}</p>
        <div className="row">
          <button className="btn" onClick={onTutorial}>{t("tutorial")}</button>
          <button className="btn" onClick={onClose}>{t("close")}</button>
        </div>
      </div>
    </div>
  );
}

export function SettingsPanel({ api, profile, onSaved, onClose }: { api: AccountsApi; profile: Profile | null; onSaved(p: Profile): void; onClose(): void }) {
  const [name, setName] = useState(profile?.name ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lang, setLangState] = useState<Lang>(getLang());
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      onSaved(await api.setName(name));
    } catch (e) {
      setError(errorText(errorCode(e)));
    } finally {
      setBusy(false);
    }
  };
  const pick = (l: Lang) => {
    setLang(l);
    setLangState(l);
  };
  return (
    <div className="modal">
      <div className="panel">
        <h2>{t("settings")}</h2>
        <div className="field-row">
          <label>{t("nickname")}</label>
          <input className="text" value={name} maxLength={12} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} />
          <button className="btn small" disabled={busy || name === profile?.name} onClick={() => void save()}>{t("save")}</button>
        </div>
        <div className="sub">{error || t("nicknameHint")}</div>
        <div className="field-row">
          <label>{t("language")}</label>
          <button className={`btn small${lang === "ko" ? " on" : ""}`} onClick={() => pick("ko")}>한국어</button>
          <button className={`btn small${lang === "en" ? " on" : ""}`} onClick={() => pick("en")}>English</button>
        </div>
        <div className="credits">{t("credits")}: Art · Nine Chronicles / Fonts · Neo둥근모, Black Han Sans</div>
        <div className="row"><button className="btn" onClick={onClose}>{t("close")}</button></div>
      </div>
    </div>
  );
}

export function LobbyScreen({ match, me, now, onCancel }: { match: MatchState; me: string; now: number; onCancel(): void }) {
  const left = Math.max(0, Math.ceil((match.endsAt - now) / 1000));
  const seats = Array.from({ length: 4 }, (_, i) => match.players[i] ?? null);
  return (
    <div className="modal lobby">
      <div className="panel">
        <h2>{t("searching")}</h2>
        <div className="seats">
          {seats.map((p, i) => (
            <div key={i} className={`seat-card${p ? " filled" : ""}${p?.id === me ? " me" : ""}`}>
              {p ? <FitName text={p.name} width={150} max={15} /> : <span className="dots">· · ·</span>}
            </div>
          ))}
        </div>
        <div className="sub">{t("lobbyFill")} · {left}s</div>
        <div className="row"><button className="btn" onClick={onCancel}>{t("cancel")}</button></div>
      </div>
    </div>
  );
}

export function EndScreen({ match, me, result, onBack, onLadder }: { match: MatchState; me: string; result: MatchResult | null; onBack(): void; onLadder(): void }) {
  const mine = match.players.find((p) => p.id === me);
  const place = mine?.place || alive(match).length || 1;
  const order = [...match.players].sort((a, b) => a.place - b.place);
  const delta = result?.delta ?? rankDelta(place);
  return (
    <div className="modal">
      <div className="panel">
        <h2>{place === 1 ? t("champion") : `${t("place")} #${place}`}</h2>
        <div className="final">
          {order.map((p) => (
            <div key={p.id} className={`final-row${p.id === me ? " mine" : ""}`}>
              <b>#{p.place}</b>
              <span>{p.name}</span>
              <em>Lv{p.level}</em>
            </div>
          ))}
        </div>
        {!match.id.startsWith("local-") && (
          <div className={`delta ${delta >= 0 ? "up" : "down"}`}>{t("rankChange")} {delta >= 0 ? "+" : ""}{delta}{result ? ` (${result.rating})` : ""}</div>
        )}
        <div className="row">
          <button className="btn" onClick={onLadder}>{t("ranking")}</button>
          <button className="btn gold" onClick={onBack}>{t("backToTitle")}</button>
        </div>
      </div>
    </div>
  );
}
