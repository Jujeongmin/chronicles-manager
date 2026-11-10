import { useEffect, useState } from "react";
import { LOADING_ART, assetUrl } from "../game/view/assets";

const TIPS = [
  "같은 유닛 3개를 모으면 별이 오릅니다",
  "근접 유닛은 전열, 원거리 유닛은 후열에 두세요",
  "같은 종족 2·4마리면 시너지가 켜집니다",
  "상대는 같은 라운드를 치른 다른 플레이어의 덱입니다",
  "10승을 하면 발할라에 입성합니다",
];

// Embers drifting up through the scene. Fixed positions, so every load looks the same and costs nothing.
const EMBERS = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: -((i * 0.73) % 6),
  duration: 5 + (i % 5),
  size: i % 3 === 0 ? 3 : 2,
}));

// A slow push-in on the clash: letterbox, impact flash pulsing at the centre, embers, title and progress.
// Shown from the first frame; the illustration fades in as soon as it has arrived.
export function LoadingScreen({ progress, leaving }: { progress: number; leaving: boolean }) {
  const [artReady, setArtReady] = useState(false);
  const [tip, setTip] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setTip((t) => (t + 1) % TIPS.length), 2600);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className={`loading${leaving ? " leaving" : ""}`}>
      <div className={`cine${artReady ? " on" : ""}`}>
        <img src={assetUrl(LOADING_ART)} alt="" draggable={false} onLoad={() => setArtReady(true)} />
        <div className="cine-flash" />
        {EMBERS.map((e, i) => (
          <i key={i} className="ember" style={{ left: `${e.left}%`, width: e.size, height: e.size, animationDelay: `${e.delay}s`, animationDuration: `${e.duration}s` }} />
        ))}
      </div>
      <div className="letterbox top" />
      <div className="letterbox bottom" />
      <div className="loading-title">
        <div className="logo">오토배틀 크로니클</div>
        <div className="logo-sub">AUTO BATTLE CHRONICLES</div>
      </div>
      <div className="loading-foot">
        <div className="tip" key={tip}>{TIPS[tip]}</div>
        <div className="bar"><i style={{ width: `${progress}%` }} /></div>
      </div>
    </div>
  );
}
