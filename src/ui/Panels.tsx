import { useEffect, useState } from "react";
import { errorText, getLang, setLang, t, type Lang } from "../game/i18n";
import { alive, rankDelta, type MatchState } from "../game/rules/match";
import type { LadderRow, MatchResult, Profile } from "../game/rules/service";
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
