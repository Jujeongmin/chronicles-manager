import { useEffect, useState } from "react";
import { sfx } from "../game/audio/sfx";
import { getLang, LANGS, onLangChange, setLang, stageLabel, t, tierOf, type Lang } from "../game/i18n";
import type { LadderRow, Profile } from "../game/rules/service";
import { TITLE_ART, assetUrl } from "../game/view/assets";
import { Crystals, Gold } from "./Content";
import { dailyReady } from "./DailyPanel";
import { itemIcon } from "../game/view/assets";
import { Portrait } from "./Portrait";

interface Props {
  profile: Profile | null;
  top: LadderRow[];
  connecting: boolean;
  online: boolean;
  busy: boolean;
  onFind(): void;
  onPractice(): void;
  onExpedition(): void;
  onExpeditionHelp(): void;
  onChampions(): void;
  onStore(): void;
  onDaily(): void;
  onLadder(): void;
  onHelp(): void;
  onSettings(): void;
}

export function TitleScreen({ profile, top, connecting, online, busy, onFind, onPractice, onExpedition, onExpeditionHelp, onChampions, onStore, onDaily, onLadder, onHelp, onSettings }: Props) {
  const [lang, setLangState] = useState<Lang>(getLang());
  useEffect(() => onLangChange(() => setLangState(getLang())), []);
  const pickLang = (l: Lang) => {
    sfx.play("click");
    setLang(l);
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
          <div className="logo one-line">{t("logo")}</div>
          {t("logo") !== "CHRONICLES MANAGER" && <div className="logo-sub">CHRONICLES MANAGER</div>}
        </div>
        <div className="tagline">{t("tagline")}</div>
        <div className="menu">
          <div className="exp-hero">
            <div className="exp-head">
              <span className="exp-title">{t("expedition")}</span>
              {run && run.stage > 0 && <span className="exp-run">{stageLabel(run.stage)} <i>{"♥".repeat(run.lives)}</i></span>}
              <button className="btn tiny exp-help" onClick={click(onExpeditionHelp)} aria-label={t("expHowTitle")}>?</button>
            </div>
            <div className="exp-flow">
              <span className="exp-step">
                <span className="exp-pic"><Portrait id="valkyrie" width={48} height={44} scale={1} head /></span>
                <em><b>1</b>{t("expStepDraft")}</em>
              </span>
              <i>›</i>
              <span className="exp-step">
                <span className="exp-pic"><i className="exp-item" style={itemIcon("bow+sword")} /></span>
                <em><b>2</b>{t("expStepSupply")}</em>
              </span>
              <i>›</i>
              <span className="exp-step">
                <span className="exp-pic"><Portrait id="white_lion_knight" width={48} height={44} scale={1} head /></span>
                <em><b>3</b>{t("expStepFight")}</em>
              </span>
            </div>
            <button className="btn gold big find exp-go" disabled={busy || !profile || connecting} onClick={click(onExpedition)}>
              {run && run.stage > 0 ? t("expContinue") : t("expStart")}
            </button>
          </div>
          <div className="menu-row">
            <button className="btn pvp-btn" disabled={!online || connecting || busy || !profile} onClick={click(onFind)}>
              <span className="pvp-swords" aria-hidden>⚔</span>
              <span>{connecting ? t("connecting") : t("start")}</span>
              <i className="pvp-live" aria-hidden />
            </button>
            <button className="btn" disabled={busy || !profile} onClick={click(onPractice)}>{t("practice")}</button>
          </div>
          <div className="menu-row five">
            <button className="btn" disabled={!profile} onClick={click(onChampions)}>{t("champions")}</button>
            <button className="btn store-btn" disabled={!profile} onClick={click(onDaily)}>{t("dailyOpen")}{profile && dailyReady(profile) && <i className="badge-dot" />}</button>
            <button className="btn gold store-btn" disabled={!profile} onClick={click(onStore)}>{t("storeOpen")}{profile && profile.freeChest.ready > 0 && <i className="badge-dot" />}</button>
            <button className="btn" onClick={click(onLadder)}>{t("ranking")}</button>
            <button className="btn" onClick={click(onHelp)}>{t("howTo")}</button>
          </div>
        </div>
        <div className="profile">
          {profile && (
            <>
              <div className="who">
                <span>{profile.name}</span>
                <span className="tier" style={{ color: tierOf(profile.rating).color }}>{tierOf(profile.rating).name} {profile.rating}</span>
                <Gold amount={profile.gold} />
                <Crystals amount={profile.crystals} />
                {!profile.named && <button className="btn tiny" onClick={click(onSettings)}>{t("pickNameShort")}</button>}
              </div>
            </>
          )}
          {!online && !connecting && <div className="tag">{t("offlineNote")}</div>}
        </div>
      </div>
      <div className="corner-right">
        <div className="lang-toggle" role="group" aria-label="Language">
          {LANGS.map((l) => (
            <button key={l.id} lang={l.id} className={`btn small${lang === l.id ? " on" : ""}`} onClick={() => pickLang(l.id)}>{l.short}</button>
          ))}
        </div>
        <button className="btn small" onClick={click(onSettings)}>{t("settings")}</button>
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

// What an expedition is, shown before the first run (and from the ? on the title card): the coach's
// three steps with pictures, then how stages, lives and gold work.
export function ExpeditionIntro({ tutorialDone, onTutorial, onGo, onClose }: { tutorialDone: boolean; onTutorial(): void; onGo(): void; onClose(): void }) {
  const steps = [
    // Small champions, whole and at 1:1: a crop of a big one reads as a jumble.
    { text: t("expHow1"), art: <Portrait id="boar_gauntlet" width={76} height={58} scale={1} /> },
    { text: t("expHow2"), art: <i className="exp-item" style={itemIcon("bow+sword")} /> },
    { text: t("expHow3"), art: <><span className="flip"><Portrait id="fox_warrior_twinblade" width={64} height={60} scale={1} /></span><b>VS</b><Portrait id="ogre_club" width={66} height={58} scale={1} /></> },
    { text: t("expHow4"), art: <span className="exp-hearts">{"♥".repeat(3)}</span> },
  ];
  return (
    <div className="modal">
      <div className="panel exp-intro" role="dialog" aria-label={t("expHowTitle")}>
        <h2>{t("expHowTitle")}</h2>
        <p className="exp-lead">{t("expHowLead")}</p>
        <ol className="exp-steps">
          {steps.map((s, i) => (
            <li key={i}>
              <span className="exp-num">{i + 1}</span>
              <span className="exp-art">{s.art}</span>
              <span className="exp-text">{s.text}</span>
            </li>
          ))}
        </ol>
        <div className="exp-actions">
          <button className="btn" onClick={onClose}>{t("close")}</button>
          <button className={`btn${tutorialDone ? "" : " gold"}`} onClick={onTutorial}>{tutorialDone ? t("tutorial") : t("expTutFirst")}</button>
          <button className={`btn${tutorialDone ? " gold" : ""}`} onClick={onGo}>{t("expGoNow")}</button>
        </div>
      </div>
    </div>
  );
}
