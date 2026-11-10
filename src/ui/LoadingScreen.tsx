import "../loading.css";
import { useEffect, useRef, useState } from "react";
import { getLang } from "../game/i18n";
import { LOADING_ART, assetUrl, preload } from "../game/view/assets";
import { DUEL_H, DUEL_W, Duel, PAIRINGS, pairingUrls } from "../game/view/Duel";

// [Korean, English]. Kept here: only the loading screen shows them.
const TIPS: [string, string][] = [
  ["같은 유닛 3개를 모으면 별이 오릅니다", "Three copies of a unit merge into a star"],
  ["근접 유닛은 오른쪽 전열, 원거리 유닛은 뒤쪽에 두세요", "Melee units go in the right (front) column, ranged ones behind"],
  ["종족·직업이 2·4·6마리 모이면 시너지가 켜집니다", "2, 4 or 6 units of one origin or class switch on a synergy"],
  ["골드 10마다 이자 1골드, 최대 5골드", "Every 10 gold earns 1 interest, up to 5"],
  ["몬스터 라운드에서 재료를 얻고, 재료 2개로 아이템을 만듭니다", "Monster rounds drop parts; two parts make an item"],
  ["마지막까지 살아남은 1명이 승리합니다", "The last player standing wins"],
];

const TAP: [string, string] = ["화면을 터치하세요", "Tap to start"];

// Embers drifting up through the scene. Fixed positions, so every load looks the same and costs nothing.
const EMBERS = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: -((i * 0.73) % 6),
  duration: 5 + (i % 5),
  size: i % 3 === 0 ? 3 : 2,
}));

function stillOnly(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Letterboxed loading: the key art first, then a scripted pixel duel as soon as its few files arrive,
// while the rest of the game loads behind it. When everything is in, a tap starts the game.
export function LoadingScreen({ progress, ready, leaving, onStart }: { progress: number; ready: boolean; leaving: boolean; onStart(): void }) {
  const [artReady, setArtReady] = useState(false);
  const [duelOn, setDuelOn] = useState(false);
  const [tip, setTip] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ko = getLang() === "ko" ? 0 : 1;

  useEffect(() => {
    const timer = window.setInterval(() => setTip((t) => (t + 1) % TIPS.length), 2800);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (stillOnly()) return;
    let duel: Duel | null = null;
    let live = true;
    const loaded = new Set<number>();
    void preload(pairingUrls(PAIRINGS[0])).then(() => {
      if (!live || !canvasRef.current) return;
      loaded.add(0);
      duel = new Duel(canvasRef.current, (p) => loaded.has(PAIRINGS.indexOf(p)));
      duel.start();
      if (import.meta.env.DEV) (window as unknown as { __duel: Duel }).__duel = duel;
      setDuelOn(true);
      // The other pairings join the loop once their files are in.
      PAIRINGS.forEach((p, i) => {
        if (i > 0) void preload(pairingUrls(p)).then(() => loaded.add(i));
      });
    });
    return () => {
      live = false;
      duel?.stop();
    };
  }, []);

  return (
    <div className={`loading${leaving ? " leaving" : ""}${ready ? " can-start" : ""}`} onPointerDown={ready ? onStart : undefined}>
      <div className={`cine${artReady ? " on" : ""}${duelOn ? " duel" : ""}`}>
        <img src={assetUrl(LOADING_ART)} alt="" draggable={false} onLoad={() => setArtReady(true)} />
        <div className="cine-flash" />
        <canvas ref={canvasRef} className="duel-canvas" width={DUEL_W} height={DUEL_H} />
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
        <div className="tip" key={tip}>{TIPS[tip][ko]}</div>
        {ready ? <div className="tap">{TAP[ko]}</div> : <div className="bar"><i style={{ width: `${progress}%` }} /></div>}
      </div>
    </div>
  );
}
