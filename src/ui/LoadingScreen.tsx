import "../loading.css";
import { useEffect, useRef, useState } from "react";
import { register, say, t } from "../game/i18n";
import { LOADING_ART, assetUrl, preload } from "../game/view/assets";
import { DUEL_H, DUEL_W, Duel, PAIRINGS, pairingUrls } from "../game/view/Duel";

// Kept here: only the loading screen shows them.
const TIPS = register("loading", {
  tip0: ["감독 2명이 한 팀, 각자 챔피언 2명을 고릅니다", "Two coaches a team, two champions each"],
  tip1: ["팀원과 같은 종족·직업을 고르면 시너지가 켜집니다", "Share an origin or class with your teammate to switch on a synergy"],
  tip2: ["돌격은 집중에, 수비는 돌격에, 집중은 수비에 강합니다", "Assault beats Hunt, Guard beats Assault, Hunt beats Guard"],
  tip3: ["앞줄이 없는 팀은 금방 무너집니다. 추천 표시를 참고하세요", "A team without a front line falls fast: follow the tips"],
  tip4: ["새로고침해도 20초 안에 돌아오면 자리가 그대로입니다", "Refreshed? Come back within 20 seconds and your seat is still yours"],
  tip5: ["3판 2선승, 먼저 두 세트를 이긴 팀이 승리합니다", "Best of three: the first team to win two sets wins"],
  tap: ["화면을 터치하세요", "Tap to start"],
});
const TIP_COUNT = Object.keys(TIPS).length - 1;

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

  useEffect(() => {
    const timer = window.setInterval(() => setTip((n) => (n + 1) % TIP_COUNT), 2800);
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
    <div className={`loading${leaving ? " leaving" : ""}${ready ? " can-start" : ""}`} onPointerDown={ready ? onStart : undefined} onClick={ready ? onStart : undefined}>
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
        <div className="logo">{t("logo")}</div>
        {t("logo") !== "CHRONICLES MANAGER" && <div className="logo-sub">CHRONICLES MANAGER</div>}
      </div>
      <div className="loading-foot">
        <div className="tip" key={tip}>{say(`loading.tip${tip}`)}</div>
        {ready ? <div className="tap">{say("loading.tap")}</div> : <div className="bar"><i style={{ width: `${progress}%` }} /></div>}
      </div>
    </div>
  );
}
