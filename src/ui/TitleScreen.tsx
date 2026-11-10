import { useState } from "react";
import { sfx } from "../game/audio/sfx";
import type { Profile } from "../game/rules/service";
import { TITLE_ART, assetUrl } from "../game/view/assets";

interface Props {
  profile: Profile | null;
  connecting: boolean;
  offline: boolean;
  busy: boolean;
  onStart(): void;
  onLadder(): void;
  onHelp(): void;
  onOffline(): void;
}

export function TitleScreen({ profile, connecting, offline, busy, onStart, onLadder, onHelp, onOffline }: Props) {
  const [muted, setMuted] = useState(sfx.muted);
  const toggleMute = () => {
    sfx.setMuted(!muted);
    setMuted(!muted);
  };
  return (
    <div className="title">
      <img className="title-art" src={assetUrl(TITLE_ART)} alt="" draggable={false} />
      <div className="title-shade" />
      <div className="title-col">
        <div className="title-logo">
          <div className="logo">오토배틀</div>
          <div className="logo">크로니클</div>
          <div className="logo-sub">AUTO BATTLE CHRONICLES</div>
        </div>
        <div className="tagline">몬스터를 뽑고, 합치고, 자동 전투로 랭킹을 올려라</div>
        <div className="menu">
          <button className="btn gold big" disabled={connecting || busy || !profile} onClick={() => { sfx.play("click"); onStart(); }}>
            {connecting ? "서버 연결 중…" : profile?.run ? `이어하기 · ${profile.run.round}라운드` : "출정"}
          </button>
          <button className="btn" onClick={() => { sfx.play("click"); onLadder(); }} disabled={connecting}>랭킹</button>
          <button className="btn" onClick={() => { sfx.play("click"); onHelp(); }}>게임 방법</button>
          {connecting && <button className="btn small" onClick={onOffline}>오프라인 연습</button>}
        </div>
        <div className="profile">
          {profile && (
            <>
              <div className="who">{profile.name}</div>
              <div className="rate">랭크 점수 <b>{profile.rating}</b> · 최고 {profile.best}승</div>
            </>
          )}
          {offline && <div className="tag">오프라인 연습: 랭킹에 반영되지 않습니다</div>}
        </div>
      </div>
      <button className="btn small corner-right" onClick={toggleMute}>{muted ? "소리 끔" : "소리 켬"}</button>
      <div className="credit">Art: Nine Chronicles assets · Fonts: Neo둥근모, Black Han Sans</div>
    </div>
  );
}
