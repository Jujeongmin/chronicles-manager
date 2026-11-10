import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useGameServer } from "@agent8/gameserver";
import { sfx } from "./game/audio/sfx";
import type { Team } from "./game/rules/battle";
import type { RunState } from "./game/rules/run";
import type { FightReport, Profile, RunEnd } from "./game/rules/service";
import { preloadAll, type BackgroundName } from "./game/view/assets";
import { FieldView, VIEW_H, VIEW_W } from "./game/view/FieldView";
import { OfflineApi, OnlineApi, type GameApi } from "./net/api";
import { BattleHud } from "./ui/BattleHud";
import { EndScreen } from "./ui/EndScreen";
import { LadderPanel, HelpPanel } from "./ui/Panels";
import { LoadingScreen } from "./ui/LoadingScreen";
import { ShopScreen } from "./ui/ShopScreen";
import { TitleScreen } from "./ui/TitleScreen";

const STAGE_W = 960;
const MIN_LOADING_MS = 2400;
const VERSE_AVAILABLE = Boolean(import.meta.env.VITE_AGENT8_VERSE);
const FORCE_OFFLINE = new URLSearchParams(window.location.search).has("offline");

export function realmForRound(round: number): BackgroundName {
  if (round <= 4) return "midgard";
  if (round <= 8) return "niflheim";
  return "muspelheim";
}

type Screen = "title" | "shop" | "battle" | "end";

export function App() {
  const { server, connected } = useGameServer();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<FieldView | null>(null);
  const [scale, setScale] = useState(1);
  const [loaded, setLoaded] = useState(0);
  const [ready, setReady] = useState(false);
  const [loadingGone, setLoadingGone] = useState(false);
  const [offlinePicked, setOfflinePicked] = useState(FORCE_OFFLINE || !VERSE_AVAILABLE);
  const [screen, setScreen] = useState<Screen>("title");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const [report, setReport] = useState<FightReport | null>(null);
  const [end, setEnd] = useState<RunEnd | null>(null);
  const [panel, setPanel] = useState<"ladder" | "help" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const api: GameApi | null = useMemo(() => {
    if (offlinePicked) return new OfflineApi();
    return connected ? new OnlineApi(server) : null;
  }, [offlinePicked, connected, server]);

  useLayoutEffect(() => {
    const measure = () => {
      const el = rootRef.current?.parentElement;
      if (el) setScale(el.clientWidth / STAGE_W);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    let live = true;
    // The loading scene stays at least this long so it is seen even when everything is cached.
    const shown = new Promise((resolve) => window.setTimeout(resolve, MIN_LOADING_MS));
    void Promise.all([
      preloadAll((done, total) => {
        if (live) setLoaded(Math.floor((done / total) * 100));
      }),
      shown,
    ]).then(() => {
      if (!live) return;
      setReady(true);
      window.setTimeout(() => {
        if (live) setLoadingGone(true);
      }, 500);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!canvasRef.current) return;
    const view = new FieldView(canvasRef.current);
    viewRef.current = view;
    view.start();
    view.showBackdrop("title", 0.05);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!api || !ready) return;
    let live = true;
    api.profile().then(
      (p) => {
        if (live) setProfile(p);
      },
      () => {
        if (live) setError("계정 정보를 불러오지 못했습니다");
      },
    );
    return () => {
      live = false;
    };
  }, [api, ready]);

  useEffect(() => {
    const unlock = () => sfx.unlock();
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  const failed = (message: string) => {
    setError(message);
    sfx.play("error");
    window.setTimeout(() => setError((now) => (now === message ? "" : now)), 2600);
  };

  const goTitle = async () => {
    setScreen("title");
    viewRef.current?.showBackdrop("title", 0.05);
    if (api) setProfile(await api.profile().catch(() => profile));
  };

  const begin = async () => {
    if (!api || busy) return;
    setBusy(true);
    try {
      const current = await api.startRun();
      setRun(current);
      setScreen("shop");
    } catch (e) {
      failed(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const onFight = (fight: FightReport) => {
    setReport(fight);
    setScreen("battle");
    const view = viewRef.current;
    if (!view) return;
    view.speed = 1;
    view.playBattle(realmForRound(fight.round), fight.mine, fight.theirs, fight.seed, () => {
      window.dispatchEvent(new CustomEvent("battle-finished"));
    });
  };

  const afterBattle = async () => {
    if (!report) return;
    if (report.end) {
      setEnd(report.end);
      setRun(null);
      setScreen("end");
      viewRef.current?.showBackdrop("title", 0.45);
      sfx.play(report.end.delta >= 0 ? "win" : "lose");
      if (api) setProfile(await api.profile().catch(() => profile));
      return;
    }
    setRun(report.run);
    setScreen("shop");
  };

  const abandon = async () => {
    if (!api) return;
    setBusy(true);
    try {
      const result = await api.abandon();
      setRun(null);
      if (result) {
        setEnd(result);
        setScreen("end");
        viewRef.current?.showBackdrop("title", 0.45);
      } else {
        await goTitle();
      }
      setProfile(await api.profile().catch(() => profile));
    } catch (e) {
      failed(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const showBoard = (board: Team) => viewRef.current?.showBoard({ board });

  return (
    <div className="stage" ref={rootRef} style={{ transform: `scale(${scale})` }}>
      <canvas ref={canvasRef} className="field" width={VIEW_W} height={VIEW_H} />
      {ready && screen === "title" && (
        <TitleScreen
          profile={profile}
          connecting={!api}
          offline={Boolean(api?.offline)}
          busy={busy}
          onStart={() => void begin()}
          onLadder={() => setPanel("ladder")}
          onHelp={() => setPanel("help")}
          onOffline={() => setOfflinePicked(true)}
        />
      )}
      {ready && screen === "shop" && run && api && (
        <ShopScreen key={`${run.id}:${run.round}`} api={api} run={run} onFight={onFight} onError={failed} onBoard={showBoard} onAbandon={() => void abandon()} />
      )}
      {ready && screen === "battle" && report && viewRef.current && (
        <BattleHud report={report} myName={profile?.name ?? "나"} view={viewRef.current} onDone={() => void afterBattle()} />
      )}
      {ready && screen === "end" && end && <EndScreen end={end} onContinue={() => void goTitle()} onLadder={() => setPanel("ladder")} />}
      {panel === "ladder" && api && <LadderPanel api={api} onClose={() => setPanel(null)} />}
      {panel === "help" && <HelpPanel onClose={() => setPanel(null)} />}
      {!loadingGone && <LoadingScreen progress={loaded} leaving={ready} />}
      {error && <div className="toast">{error}</div>}
    </div>
  );
}
