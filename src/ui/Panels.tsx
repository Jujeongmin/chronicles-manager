import { useEffect, useState } from "react";
import { errorText, getLang, LANGS, setLabel, setLang, stageLabel, t, tierOf, unitName, type Lang } from "../game/i18n";
import { fightStats } from "../game/rules/battle";
import { LOBBY_MS, rankDelta, type MatchState } from "../game/rules/match";
import type { ExpeditionRow, LadderRow, MatchResult, Profile } from "../game/rules/service";
import type { AccountsApi } from "../net/client";
import { errorCode } from "../net/client";
import { sfx } from "../game/audio/sfx";
import { onVolumeChange, setVolume, volumes, type Volumes } from "../game/audio/volume";
import { Gold } from "./Content";
import { adsOffered, watchAndClaim } from "./ShopPanel";
import { FitName } from "./FitName";
import { Portrait } from "./Portrait";

export function LadderPanel({ api, profile, onEditName, onClose }: { api: AccountsApi; profile: Profile | null; onEditName(): void; onClose(): void }) {
  const [tab, setTab] = useState<"ranked" | "expedition">("ranked");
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
  const myIndex = rows ? rows.findIndex((r) => r.mine) : -1;
  const tabs = (
    <div className="ladder-tabs">
      <button className={`hp-fchip${tab === "ranked" ? " on" : ""}`} onClick={() => setTab("ranked")}>{t("rankedTab")}</button>
      <button className={`hp-fchip${tab === "expedition" ? " on" : ""}`} onClick={() => setTab("expedition")}>{t("expRanking")}</button>
    </div>
  );
  if (tab === "expedition") return <ExpeditionLadder api={api} profile={profile} tabs={tabs} onClose={onClose} />;
  return (
    <div className="modal">
      <div className="panel wide ladder-panel">
        <h2>{t("seasonRanking")}</h2>
        {tabs}
        {api.offline && <p className="sub">{t("offlineNote")}</p>}
        {rows && rows.length > 0 && (
          <div className="ladder-cols">
            <span>{t("rankCol")}</span>
            <span>{t("nameCol")}</span>
            <span>{t("gamesCol")}</span>
            <span>{t("rankPoints")}</span>
          </div>
        )}
        <div className="ladder">
          {failed && <p className="ladder-empty">{t("failed")}</p>}
          {rows === null && !failed && <p className="ladder-empty">{t("loading")}</p>}
          {rows?.length === 0 && <p className="ladder-empty">{t("noRecords")}</p>}
          {rows?.map((r, i) => (
            <div key={i} className={`ladder-row${i < 3 ? ` top r${i + 1}` : ""}${r.mine ? " mine" : ""}`}>
              <span className="pos">{i < 3 ? <i className="medal">{i + 1}</i> : i + 1}</span>
              <span className="name">{r.name}{r.mine && <em className="me-tag">{t("you")}</em>}</span>
              <span className="best">{r.games}</span>
              <b className="tier" style={{ color: tierOf(r.rating).color }}>{r.rating}</b>
            </div>
          ))}
          {rows && rows.length > 0 && rows.length < 5 && <p className="ladder-few">{t("fewRecords")}</p>}
        </div>
        {profile && (
          <div className="ladder-me">
            <span className="ladder-me-who">
              <em>{t("myRank")}</em>
              <b>{myIndex >= 0 ? `#${myIndex + 1}` : t("notRanked")}</b>
              <span className="tier" style={{ color: tierOf(profile.rating).color }}>{tierOf(profile.rating).name} {profile.rating}</span>
              <span className="dim">{profile.name}</span>
            </span>
            <button className="btn small" onClick={onEditName}>{t("editName")}</button>
          </div>
        )}
        <div className="row"><button className="btn" onClick={onClose}>{t("close")}</button></div>
      </div>
    </div>
  );
}

function ExpeditionLadder({ api, profile, tabs, onClose }: { api: AccountsApi; profile: Profile | null; tabs: React.ReactNode; onClose(): void }) {
  const [rows, setRows] = useState<ExpeditionRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    api.expeditionLadder().then(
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
  const myIndex = rows ? rows.findIndex((r) => r.mine) : -1;
  return (
    <div className="modal">
      <div className="panel wide ladder-panel">
        <h2>{t("expRanking")}</h2>
        {tabs}
        {rows && rows.length > 0 && (
          <div className="ladder-cols exp">
            <span>{t("rankCol")}</span>
            <span>{t("nameCol")}</span>
            <span>{t("bestCleared")}</span>
          </div>
        )}
        <div className="ladder">
          {failed && <p className="ladder-empty">{t("failed")}</p>}
          {rows === null && !failed && <p className="ladder-empty">{t("loading")}</p>}
          {rows?.length === 0 && <p className="ladder-empty">{t("noRecords")}</p>}
          {rows?.map((r, i) => (
            <div key={i} className={`ladder-row exp${i < 3 ? ` top r${i + 1}` : ""}${r.mine ? " mine" : ""}`}>
              <span className="pos">{i < 3 ? <i className="medal">{i + 1}</i> : i + 1}</span>
              <span className="name">{r.name}{r.mine && <em className="me-tag">{t("you")}</em>}</span>
              <b className="tier">{stageLabel(r.best)}</b>
            </div>
          ))}
        </div>
        {profile && (
          <div className="ladder-me">
            <span className="ladder-me-who">
              <em>{t("myRank")}</em>
              <b>{myIndex >= 0 ? `#${myIndex + 1}` : t("notRanked")}</b>
              <span className="tier">{t("bestStage")} {stageLabel(profile.expedition.best)}</span>
              {profile.expedition.stage > 0 && <span className="dim">{t("expRun")} · {stageLabel(profile.expedition.stage)} · {"\u2665".repeat(profile.expedition.lives)}</span>}
            </span>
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
  const [vol, setVol] = useState<Volumes>(volumes());
  useEffect(() => onVolumeChange(() => setVol(volumes())), []);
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
          <span className="lang-list">
            {LANGS.map((l) => (
              <button key={l.id} lang={l.id} className={`btn small${lang === l.id ? " on" : ""}`} onClick={() => pick(l.id)}>{l.label}</button>
            ))}
          </span>
        </div>
        <div className="volumes">
          {(["master", "music", "sfx"] as const).map((key) => (
            <label key={key} className="volume-row">
              <span>{t(key === "master" ? "volumeMaster" : key === "music" ? "volumeMusic" : "volumeSfx")}</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(vol[key] * 100)}
                onChange={(e) => setVolume(key, Number(e.target.value) / 100)}
                onPointerUp={() => key !== "music" && sfx.play("hit")}
              />
              <b>{Math.round(vol[key] * 100)}</b>
            </label>
          ))}
        </div>
        <div className="credits">{t("credits")}: Art · Nine Chronicles / Fonts · Neo둥근모, Black Han Sans, Fusion Pixel Font</div>
        <div className="row"><button className="btn" onClick={onClose}>{t("close")}</button></div>
      </div>
    </div>
  );
}

// Banner art per seat: the four heroes, so a filled seat reads as a champion stepping in.
const SEAT_ART = ["valkyrie", "white_lion_knight", "sea_god_ran", "verdandi"];

export function LobbyScreen({ match, me, now, onCancel }: { match: MatchState; me: string; now: number; onCancel(): void }) {
  const left = Math.max(0, Math.ceil((match.endsAt - now) / 1000));
  const total = LOBBY_MS / 1000;
  const seats = Array.from({ length: 4 }, (_, i) => match.players[i] ?? null);
  const filled = seats.filter(Boolean).length;
  return (
    <div className="modal lobby">
      <div className="panel lobby-panel">
        <div className="lobby-head">
          <span className="px-spinner" aria-hidden="true"><i /><i /><i /><i /></span>
          <h2>{t("searching")}</h2>
          <span className="lobby-count">{filled}/4</span>
        </div>
        <div className="seats">
          {seats.map((p, i) => (
            <div key={i} className={`seat-card team-${i < 2 ? "a" : "b"}${p ? " filled" : ""}${p?.id === me ? " me" : ""}`}>
              <span className="seat-no">{i < 2 ? t("teamA") : t("teamB")} {(i % 2) + 1}</span>
              {p ? (
                <>
                  <span className="seat-art"><Portrait id={SEAT_ART[i]} width={96} height={84} scale={1} /></span>
                  <FitName className="seat-name" text={p.name} width={132} max={15} min={11} />
                  <span className="seat-state">{p.id === me ? `${t("you")} · ${t("joined")}` : t("joined")}</span>
                </>
              ) : (
                <>
                  <span className="seat-art empty"><b>?</b></span>
                  <span className="seat-name dim">{t("emptySeat")}</span>
                  <span className="seat-state wait"><i /><i /><i /></span>
                </>
              )}
            </div>
          ))}
        </div>
        <div className="lobby-timer">
          <div className="lobby-bar"><i style={{ width: `${Math.min(100, (left / total) * 100)}%` }} /></div>
          <div className="lobby-note">
            {filled >= 4 || left === 0 ? t("startingNow") : t("botsInN", { n: left })}
          </div>
        </div>
        <div className="row"><button className="btn lobby-cancel" onClick={onCancel}>{t("cancel")}</button></div>
      </div>
    </div>
  );
}

interface EndProps {
  match: MatchState;
  me: string;
  result: MatchResult | null;
  api: AccountsApi;
  profile: Profile | null;
  onProfile(p: Profile): void;
  onResult(r: MatchResult): void;
  onBack(): void;
  onLadder(): void;
  onNextStage(): void;
}

export function EndScreen({ match, me, result, api, profile, onProfile, onResult, onBack, onLadder, onNextStage }: EndProps) {
  const [adBusy, setAdBusy] = useState(false);
  const [adNote, setAdNote] = useState("");
  const expedition = match.mode === "expedition";
  const mine = match.players.find((p) => p.id === me);
  const place = mine?.place || 2;
  const myTeam = mine?.team ?? 0;
  const delta = result?.delta ?? rankDelta(place);
  const won = place === 1;
  // Damage over every set, per champion; the top one is the match MVP.
  const totals = new Map<string, { side: 0 | 1; id: string; damage: number; kills: number }>();
  for (const f of match.fights) {
    for (const s of fightStats(f.left, f.right, f.seed)) {
      const key = `${s.side}:${s.id}`;
      const row = totals.get(key) ?? { side: s.side, id: s.id, damage: 0, kills: 0 };
      row.damage += s.damage;
      row.kills += s.kills;
      totals.set(key, row);
    }
  }
  // The MVP comes from the winning team.
  const mvp = [...totals.values()].filter((r) => match.winner === null || r.side === match.winner).sort((a, b) => b.damage - a.damage)[0];
  const mvpCoach = mvp ? match.players.find((p) => p.team === mvp.side && p.champs.includes(mvp.id)) : undefined;
  const column = (team: 0 | 1) => (
    <div className={`end-team ${team === myTeam ? "us" : "them"}${match.winner === team ? " won" : ""}`}>
      <div className="end-team-title">{team === myTeam ? t("ourTeam") : t("theirTeam")} <b>{match.score[team]}</b></div>
      {match.players.filter((p) => p.team === team).map((p) => (
        <div key={p.id} className={`end-coach${p.id === me ? " mine" : ""}`}>
          <span className="end-name">
            {p.name}
            {p.id === me && <em className="me-tag">{t("you")}</em>}
            {p.surrendered && <em className="end-out">{t("surrenderedWord")}</em>}
          </span>
          <span className="end-champs">
            {p.champs.map((id) => (
              <span key={id} className="end-champ">
                <Portrait id={id} width={48} height={44} scale={1} bust />
                <span>{unitName(id)}</span>
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
  // Rewarded ads: double this match's gold, or give back the expedition run just lost.
  const canAd = !!result && !!profile && adsOffered(api);
  const goldAd = canAd && (result?.gold ?? 0) > 0 && !result?.adDoubled && (profile?.adsLeft.gold2x ?? 0) > 0;
  const lifeAd = canAd && expedition && !won && result?.expedition?.stage === 0 && (profile?.adsLeft.expLife ?? 0) > 0;
  const watch = async (kind: "gold2x" | "expLife") => {
    if (!result) return;
    setAdBusy(true);
    setAdNote("");
    const got = await watchAndClaim(api, kind, match.id);
    setAdBusy(false);
    if (typeof got === "string") {
      setAdNote(got);
      return;
    }
    onProfile(got);
    sfx.play("buy");
    if (kind === "gold2x") onResult({ ...result, gold: (result.gold ?? 0) * 2, adDoubled: true });
    else onResult({ ...result, expedition: got.expedition });
  };
  return (
    <div className="modal">
      <div className={`panel end-panel${won ? " won" : " lost"}`}>
        <h2 className={won ? "end-win" : "end-lose"}>
          {expedition
            ? `${t("expedition")} ${stageLabel(match.stage ?? 1)} ${won ? t("stageCleared") : t("stageFailed")}`
            : mine?.surrendered ? t("surrenderedWord") : won ? t("matchWon") : t("matchLost")}
        </h2>
        <div className="end-score">
          <span className="end-side us">{t("ourTeam")}</span>
          <b>{match.score[myTeam]} : {match.score[myTeam === 0 ? 1 : 0]}</b>
          <span className="end-side them">{t("theirTeam")}</span>
        </div>
        <div className="end-sets">
          {match.fights.map((f, i) => (
            <span key={i} className={f.winner === myTeam ? "won" : "lost"}>{setLabel(i + 1)} {f.winner === myTeam ? t("victory") : t("defeat")}</span>
          ))}
        </div>
        {mvp && (
          <div className={`end-mvp ${mvp.side === myTeam ? "us" : "them"}`}>
            <span className="mvp">{t("mvp")}</span>
            <Portrait id={mvp.id} width={64} height={56} scale={1} bust />
            <span className="end-mvp-text">
              <b>{unitName(mvp.id)}</b>
              <span>{mvpCoach?.name} · {t("damageDealt")} {mvp.damage} · {t("killsWord")} {mvp.kills}</span>
            </span>
          </div>
        )}
        <div className="end-teams">
          {column(myTeam)}
          {column(myTeam === 0 ? 1 : 0)}
        </div>
        {(expedition || !match.id.startsWith("local-")) && (
          <div className="end-rewards">
            {!expedition && (
              <span className={`end-delta ${delta >= 0 ? "up" : "down"}`}>
                {t("rankChange")} <b>{delta >= 0 ? "+" : ""}{delta}</b>{result && <span> → {result.rating}</span>}
              </span>
            )}
            {expedition && result?.expedition && (
              <span className="end-run">
                {result.expedition.stage > 0
                  ? <>{won ? t("nextStage") : t("tryAgain")} <b>{stageLabel(result.expedition.stage)}</b> · {t("livesWord")} <b className="hearts">{"\u2665".repeat(result.expedition.lives)}</b></>
                  : <>{t("runOver")} · {t("bestStage")} <b>{stageLabel(result.expedition.best)}</b></>}
              </span>
            )}
            {(result?.gold ?? 0) > 0 && <span className="end-gold">+<Gold amount={result?.gold ?? 0} />{result?.adDoubled && <em className="end-x2">x2</em>}</span>}
          </div>
        )}
        {(goldAd || lifeAd || adNote) && (
          <div className="end-ads">
            {goldAd && <button className="btn small ad-btn" disabled={adBusy} onClick={() => void watch("gold2x")}>{t("adGold2x")} <em>({profile?.adsLeft.gold2x})</em></button>}
            {lifeAd && <button className="btn small ad-btn" disabled={adBusy} onClick={() => void watch("expLife")}>{t("adExpLife")}</button>}
            {adNote && <span className="end-ad-note">{adNote}</span>}
          </div>
        )}
        <div className="row">
          <button className="btn" onClick={onLadder}>{t("ranking")}</button>
          {expedition ? (
            <>
              <button className="btn" onClick={onBack}>{t("backToTitle")}</button>
              <button className="btn gold" disabled={!result} onClick={onNextStage}>
                {result?.expedition && result.expedition.stage === 0 ? t("expNewRun") : won ? t("nextStage") : t("tryAgain")}
              </button>
            </>
          ) : (
            <button className="btn gold" onClick={onBack}>{t("backToTitle")}</button>
          )}
        </div>
      </div>
    </div>
  );
}
