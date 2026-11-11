import { useEffect, useState } from "react";
import { music } from "../game/audio/music";
import { sfx } from "../game/audio/sfx";
import { getLang, onLangChange, setLang, stageLabel, t, tierOf, type Lang } from "../game/i18n";
import type { LadderRow, Profile } from "../game/rules/service";
import { TITLE_ART, assetUrl } from "../game/view/assets";
import { Gold } from "./Content";

interface Props {
  profile: Profile | null;
  top: LadderRow[];
  connecting: boolean;
  online: boolean;
  busy: boolean;
  onFind(): void;
  onPractice(): void;
  onExpedition(): void;
  onChampions(): void;
  onLadder(): void;
  onHelp(): void;
  onSettings(): void;
}

export function TitleScreen({ profile, top, connecting, online, busy, onFind, onPractice, onExpedition, onChampions, onLadder, onHelp, onSettings }: Props) {
  const [muted, setMuted] = useState(sfx.muted);
  const [lang, setLangState] = useState<Lang>(getLang());
  useEffect(() => onLangChange(() => setLangState(getLang())), []);
  const pickLang = (l: Lang) => {
    sfx.play("click");
    setLang(l);
  };
  const toggleMute = () => {
    sfx.setMuted(!muted);
    music.setMuted(!muted);
    setMuted(!muted);
  };
  const run = profile?.expedition;
  const click = (fn: () => void) => () => {
    sfx.play("click");
    fn();
  };
  return (
    <div className="title">
      <img className="title-art" src={assetUrl(TITLE_ART)} alt="" draggable={false} />
      <div className="title-shade" />
      <div className="title-col">
        <div className="title-logo">
          <div className="logo one-line">크로니클 매니저</div>
          <div className="logo-sub">CHRONICLES MANAGER</div>
        </div>
        <div className="tagline">{t("tagline")}</div>
        <div className="menu">
          <button className="btn gold big find" disabled={!online || connecting || busy || !profile} onClick={click(onFind)}>
            {connecting ? t("connecting") : t("start")}
          </button>
          <div className="live-note"><i />{t("liveNote")}</div>
          <div className="menu-row">
            <button className="btn expedition-btn" disabled={busy || !profile || connecting} onClick={click(onExpedition)}>
              <span>{t("expedition")}</span>
              <small>
                {run && run.stage > 0 ? (
                  <>{stageLabel(run.stage)} · {"\u2665".repeat(run.lives)}</>
                ) : t("expNewRun")}
              </small>
            </button>
            <button className="btn" disabled={busy || !profile} onClick={click(onPractice)}>{t("practice")}</button>
          </div>
          <div className="menu-row three">
            <button className="btn" disabled={!profile} onClick={click(onChampions)}>{t("champions")}</button>
            <button className="btn" onClick={click(onLadder)}>{t("ranking")}</button>
            <button className="btn" onClick={click(onHelp)}>{t("howTo")}</button>
          </div>
        </div>
        <div className="profile">
          {profile && (
            <>
              <div className="who">
                <span>{profile.name}</span>
                <button className="btn tiny" onClick={click(onSettings)}>{t("editName")}</button>
              </div>
              {!profile.named && <div className="tag warn">{t("pickName")}</div>}
              <div className="rate">
                <span className="tier" style={{ color: tierOf(profile.rating).color }}>{tierOf(profile.rating).name}</span> · {t("rankPoints")} <b>{profile.rating}</b>
                {" · "}<Gold amount={profile.gold} />
              </div>
              {profile.recPlays > 0 && (
                <div className="rate rec-stats">
                  {t("recordStats")} {profile.recPlays}{t("timesWord")} · {profile.recWins}{t("winsWord")}
                </div>
              )}
            </>
          )}
          {!online && !connecting && <div className="tag">{t("offlineNote")}</div>}
        </div>
      </div>
      <div className="corner-right">
        <div className="lang-toggle" role="group" aria-label="Language">
          <button className={`btn small${lang === "ko" ? " on" : ""}`} onClick={() => pickLang("ko")}>한국어</button>
          <button className={`btn small${lang === "en" ? " on" : ""}`} onClick={() => pickLang("en")}>EN</button>
        </div>
        <button className="btn small" onClick={click(onSettings)}>{t("settings")}</button>
        <button className="btn small" onClick={toggleMute}>{muted ? t("soundOff") : t("soundOn")}</button>
      </div>
      <div className="hall">
        <div className="hall-title">{t("top3")}</div>
        {[0, 1, 2].map((i) => {
          const row = top[i];
          return (
            <div key={i} className={`hall-row r${i + 1}`}>
              <b>{i + 1}</b>
              <span className="hall-name">{row ? row.name : "—"}</span>
              {row && <span className="tier" style={{ color: tierOf(row.rating).color }}>{row.rating}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
