import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { useGameServer } from "@agent8/gameserver";
import { music, type Track } from "./game/audio/music";
import { sfx } from "./game/audio/sfx";
import { errorText, onLangChange, t } from "./game/i18n";
import { player, type MatchState } from "./game/rules/match";
import type { LadderRow, MatchResult, Profile } from "./game/rules/service";
import { preload, preloadAll } from "./game/view/assets";
import { PAIRINGS, pairingUrls } from "./game/view/Duel";
import { FieldView, VIEW_H, VIEW_W } from "./game/view/FieldView";
import { markStep, track as trackEvent } from "./net/analytics";
import { LocalMatch, OfflineAccounts, OnlineAccounts, OnlineMatch, errorCode, type AccountsApi, type MatchClient, type RemoteServer } from "./net/client";
import { GameScreen } from "./ui/GameScreen";
import { LoadingScreen } from "./ui/LoadingScreen";
import { HelpPanel } from "./ui/HelpPanel";
import { ChampionsPanel } from "./ui/Content";
import { DailyPanel } from "./ui/DailyPanel";
import { ShopPanel } from "./ui/ShopPanel";
import { EndScreen, LadderPanel, LobbyScreen, SettingsPanel } from "./ui/Panels";
import { ExpeditionIntro, TitleScreen } from "./ui/TitleScreen";
import { Tutorial } from "./ui/Tutorial";
import { FunnelView, funnelAsked } from "./ui/FunnelView";

// The stage is 540 high; its width follows the screen, from 16:9 (960) up to 20:9 (1200), so a
// phone's wide screen is filled instead of left with black bars at the sides.
const STAGE_H = 540;
const STAGE_MIN_W = 960;
const STAGE_MAX_W = 1200;
const MIN_LOADING_MS = 1200;
const VERSE_AVAILABLE = Boolean(import.meta.env.VITE_AGENT8_VERSE);
const FORCE_OFFLINE = new URLSearchParams(window.location.search).has("offline");
const TUTORIAL_KEY = "abc-tutorial-done";

function tutorialSeen(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === "1";
  } catch {
    return false;
  }
}

// The expedition explained once, before the first run.
const EXP_INTRO_KEY = "cm-exp-intro-seen";

function expIntroSeen(): boolean {
  try {
    return localStorage.getItem(EXP_INTRO_KEY) === "1";
  } catch {
    return false;
  }
}

function markExpIntroSeen(): void {
  try {
    localStorage.setItem(EXP_INTRO_KEY, "1");
  } catch {
    // Seeing it twice is fine.
  }
}

function markTutorialSeen(): void {
  try {
    localStorage.setItem(TUTORIAL_KEY, "1");
  } catch {
    // Seeing it twice is fine.
  }
}

export function App() {
  const { server, connected, account, joinRoom, leaveRoom } = useGameServer();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<FieldView | null>(null);
  const [fit, setFit] = useState({ scale: 1, width: STAGE_MIN_W, left: 0, top: 0 });
  const scale = fit.scale;
  const [loaded, setLoaded] = useState(0);
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [loadingGone, setLoadingGone] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [top, setTop] = useState<LadderRow[]>([]);
  const [client, setClient] = useState<MatchClient | null>(null);
  const [match, setMatch] = useState<MatchState | null>(null);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [panel, setPanel] = useState<"ladder" | "help" | "settings" | "champions" | "store" | "daily" | "expIntro" | null>(null);
  const [tutorial, setTutorial] = useState(false);
  const [forceTutorial, setForceTutorial] = useState(false);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  const online = VERSE_AVAILABLE && !FORCE_OFFLINE && connected;
  const api: AccountsApi = useMemo(() => (online ? new OnlineAccounts(server as unknown as RemoteServer) : new OfflineAccounts()), [online, server]);

  useEffect(() => onLangChange(rerender), []);

  // Development only: the server connection, for checking remote functions from the console.
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __server: unknown }).__server = server;
  }, [server]);

  useLayoutEffect(() => {
    // The stage fits the box it sits in, whichever side runs out first. The host page resizes the
    // game's frame without always firing a resize event, so the box itself is watched.
    const measure = () => {
      const el = rootRef.current?.parentElement;
      if (!el || el.clientWidth === 0 || el.clientHeight === 0) return;
      const wide = Math.round((STAGE_H * el.clientWidth) / el.clientHeight / 2) * 2;
      const width = Math.max(STAGE_MIN_W, Math.min(STAGE_MAX_W, wide));
      const k = Math.min(el.clientWidth / width, el.clientHeight / STAGE_H);
      setFit({ scale: k, width, left: Math.round((el.clientWidth - width * k) / 2), top: Math.round((el.clientHeight - STAGE_H * k) / 2) });
    };
    measure();
    window.addEventListener("resize", measure);
    const box = rootRef.current?.parentElement;
    const watcher = typeof ResizeObserver !== "undefined" && box ? new ResizeObserver(measure) : null;
    if (watcher && box) watcher.observe(box);
    return () => {
      window.removeEventListener("resize", measure);
      watcher?.disconnect();
    };
  }, []);

  useEffect(() => {
    let live = true;
    const shown = new Promise((resolve) => window.setTimeout(resolve, MIN_LOADING_MS));
    void Promise.all([
      // The loading cinematic's first duel goes first, so it starts before the rest crowds the network.
      preload(pairingUrls(PAIRINGS[0])).then(() =>
        preloadAll((done, total) => {
          if (live) setLoaded(Math.floor((done / total) * 100));
        }),
      ),
      shown,
    ]).then(() => {
      if (live) setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  // The battle field is half the stage's size in pixels: as wide as the stage, always.
  useEffect(() => {
    viewRef.current?.setWidth(fit.width / 2);
  }, [fit.width]);

  useEffect(() => {
    if (!canvasRef.current) return;
    const view = new FieldView(canvasRef.current);
    viewRef.current = view;
    view.start();
    if (import.meta.env.DEV) (window as unknown as { __view: FieldView }).__view = view;
    view.showBackdrop("title", 0.05);
    view.setWidth(fit.width / 2);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => (current === message ? "" : current)), 2600);
  };

  useEffect(() => {
    if (!ready) return;
    let live = true;
    api.ladder().then(
      (rows) => {
        if (live) setTop(rows.slice(0, 3));
      },
      () => undefined,
    );
    api.profile().then(
      (p: Profile) => {
        if (!live) return;
        setProfile(p);
        markStep(api, "open");
      },
      () => {
        if (live) showToast(errorText("server"));
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, ready]);

  useEffect(() => {
    const unlock = () => {
      sfx.unlock();
      music.unlock();
    };
    // A phone may not count the first touch's pointerdown as a gesture, so touchend and click unlock too.
    const events = ["pointerdown", "touchend", "click", "keydown"] as const;
    for (const ev of events) window.addEventListener(ev, unlock, { passive: true });
    const visibility = () => {
      sfx.setHidden(document.hidden);
      music.setHidden(document.hidden);
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      for (const ev of events) window.removeEventListener(ev, unlock);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  // Follow the match the client is in.
  useEffect(() => {
    if (!client) return;
    return client.subscribe((m) => {
      setMatch(m);
      // Handy when checking a match from the browser console during development.
      if (import.meta.env.DEV) (window as unknown as { __match: MatchState }).__match = m;
    });
  }, [client]);

  useEffect(() => {
    if (!client) return;
    const timer = window.setInterval(() => setNow(client.now()), 500);
    return () => window.clearInterval(timer);
  }, [client]);

  // The first practice draft teaches the screen; its clock waits meanwhile.
  useEffect(() => {
    if (!client || !match || match.phase !== "ban") return;
    if (!(client instanceof LocalMatch)) return;
    if (forceTutorial || !tutorialSeen()) setTutorial(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, match?.phase]);

  // The tutorial stops the practice clock while one of its steps is on screen.
  const [tutPause, setTutPause] = useState(false);
  useEffect(() => {
    if (client instanceof LocalMatch) client.setPaused(tutorial && tutPause);
  }, [client, tutorial, tutPause]);

  // Analytics (net/analytics.ts): a match begun, its first battle, its end, and which panels open.
  const matchId = match?.id ?? "";
  const modeOf = (m: MatchState) => (m.mode === "expedition" ? "expedition" : client?.offline ? (tutorial ? "tutorial" : "practice") : "ranked");
  useEffect(() => {
    if (!matchId || !match) return;
    markStep(api, "match");
    trackEvent("match_start", { mode: modeOf(match) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId]);
  const battleKey = match?.phase === "battle" ? `${match.id}:${match.round}` : "";
  useEffect(() => {
    if (!battleKey || !match) return;
    markStep(api, "battle");
    trackEvent("battle", { mode: modeOf(match), round: match.round });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battleKey]);
  useEffect(() => {
    if (panel) trackEvent("panel", { name: panel });
  }, [panel]);

  // Rank points come back from the server once it has settled the match.
  const overId = match?.phase === "over" ? match.id : "";
  useEffect(() => {
    if (!overId || !client) return;
    const place = player(match as MatchState, client.me)?.place ?? 0;
    sfx.play(place === 1 ? "win" : "lose");
    markStep(api, "end");
    trackEvent("match_end", { mode: modeOf(match as MatchState), place });
    // Practice pays nothing; an offline expedition stage is paid in this browser.
    if (client.offline && !overId.startsWith("localx-")) return;
    let live = true;
    const ask = (tries: number) => {
      api.result(overId).then((r) => {
        if (!live) return;
        if (r) setResult(r);
        else if (tries > 0) window.setTimeout(() => ask(tries - 1), 1500);
      }, () => undefined);
    };
    ask(5);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overId]);

  const enter = (c: MatchClient) => {
    setResult(null);
    setMatch(null);
    setClient(c);
  };

  const find = async () => {
    if (busy || !profile) return;
    setBusy(true);
    try {
      enter(await OnlineMatch.connect(server as unknown as RemoteServer, joinRoom, leaveRoom, account));
    } catch (e) {
      showToast(errorText(errorCode(e)));
    } finally {
      setBusy(false);
    }
  };

  // A first-time player goes straight from the loading screen into a practice match with the tutorial.
  const firstRun = useRef(!tutorialSeen());
  useEffect(() => {
    if (!firstRun.current || !started || !profile || client) return;
    firstRun.current = false;
    enter(new LocalMatch(profile.name, { own: profile.owned, levels: profile.levels, easy: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, profile, client]);

  // After a refresh: back into the match this account was in, if it is still running.
  const resumed = useRef(false);
  useEffect(() => {
    if (!online || !profile || client || resumed.current) return;
    resumed.current = true;
    const remote = server as unknown as RemoteServer;
    (remote.remoteFunction("resume", []) as Promise<{ roomId: string } | null>).then(
      async (answer) => {
        if (!answer?.roomId) return;
        try {
          const back = await OnlineMatch.connect(remote, joinRoom, leaveRoom, account, answer.roomId);
          // Only a match under way is worth going back to; a lobby is left again.
          // subscribe() answers at once with the match it has, before it returns its unsubscribe.
          let off = () => {};
          const state = await new Promise<MatchState | null>((resolve) => {
            off = back.subscribe((m) => resolve(m));
            window.setTimeout(() => resolve(null), 3000);
          });
          off();
          if (!state || state.phase === "lobby" || state.phase === "over") {
            await back.quit();
            return;
          }
          enter(back);
          showToast(t("resumed"));
        } catch {
          // The match is over or was given up: stay on the title.
        }
      },
      () => undefined,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, profile, client]);

  // Practice; with the tutorial (asked for, or never seen) the enemy is weak, so it is won.
  const practice = (tutorial = false) => {
    if (!profile) return;
    enter(new LocalMatch(profile.name, { own: profile.owned, levels: profile.levels, easy: tutorial || !tutorialSeen() }));
  };

  // The next expedition stage (a new run if none is under way): a private room on the server, or
  // here in the browser offline.
  const expedition = async () => {
    if (busy || !profile) return;
    setBusy(true);
    try {
      const run = await api.startExpedition();
      if (run.roomId) {
        enter(await OnlineMatch.connect(server as unknown as RemoteServer, joinRoom, leaveRoom, account, run.roomId));
      } else {
        enter(new LocalMatch(profile.name, { expedition: { stage: run.stage }, own: profile.owned, levels: profile.levels }));
      }
    } catch (e) {
      showToast(errorText(errorCode(e)));
    } finally {
      setBusy(false);
    }
  };

  // From the end of an expedition stage straight into the next.
  const nextStage = async () => {
    client?.close();
    setClient(null);
    setMatch(null);
    await expedition();
  };

  const backToTitle = async () => {
    client?.close();
    setClient(null);
    setMatch(null);
    setTutorial(false);
    setForceTutorial(false);
    viewRef.current?.showBackdrop("title", 0.05);
    setProfile(await api.profile().catch(() => profile));
    setTop(await api.ladder().then((rows) => rows.slice(0, 3)).catch(() => top));
  };

  const quit = async () => {
    if (!client) return;
    await client.quit();
    await backToTitle();
  };

  // A lobby that should have started long ago (its room stopped answering): back to the title.
  useEffect(() => {
    if (!client || !match || match.phase !== "lobby" || client.offline) return;
    if (now > match.endsAt + 12_000) {
      showToast(errorText("server"));
      void quit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);

  const me = client ? client.me : "";
  const screen = !client || !match ? "title" : match.phase === "lobby" ? "lobby" : match.phase === "over" ? "end" : "game";

  // Music by what is on screen.
  const meIn = client && match ? player(match, client.me) : undefined;
  const track: Track =
    screen === "title" ? "bgm_title"
    : screen === "end" ? (meIn?.place === 1 ? "bgm_pvp_win" : "bgm_pvp_lose")
    : screen === "game" && match?.phase === "battle" ? (match.round <= 1 ? "bgm_stage_green" : match.round === 2 ? "bgm_jotunheim_01" : "bgm_muspelheim_01")
    : "bgm_shop";
  useEffect(() => {
    music.play(track);
  }, [track]);

  useEffect(() => {
    if (started && screen === "title" && profile) markStep(api, "title");
  }, [started, screen, profile, api]);

  useEffect(() => {
    if (screen === "end") viewRef.current?.showBackdrop("title", 0.45);
    if (screen === "lobby") viewRef.current?.showBackdrop("hall", 0.4);
  }, [screen]);

  return (
    <div className={`stage${scale < 0.8 ? " compact" : ""}`} ref={rootRef} style={{ width: fit.width, left: fit.left, top: fit.top, transform: `scale(${scale})` }}>
      <canvas ref={canvasRef} className="field" width={VIEW_W} height={VIEW_H} />
      {/* Names over the field, drawn finer by FieldView (it takes the canvas right after its own). */}
      <canvas className="field field-text" />
      {ready && screen === "title" && (
        <TitleScreen
          profile={profile}
          top={top}
          connecting={VERSE_AVAILABLE && !FORCE_OFFLINE && !connected}
          online={online}
          busy={busy}
          onFind={() => void find()}
          onPractice={() => practice()}
          onExpedition={() => (expIntroSeen() ? void expedition() : setPanel("expIntro"))}
          onExpeditionHelp={() => setPanel("expIntro")}
          onChampions={() => setPanel("champions")}
          onStore={() => setPanel("store")}
          onDaily={() => setPanel("daily")}
          onLadder={() => setPanel("ladder")}
          onHelp={() => setPanel("help")}
          onSettings={() => setPanel("settings")}
        />
      )}
      {ready && screen === "lobby" && match && <LobbyScreen match={match} me={me} now={now} onCancel={() => void quit()} />}
      {ready && screen === "game" && match && client && viewRef.current && (
        <GameScreen client={client} match={match} view={viewRef.current} profile={profile} onToast={showToast} onQuit={() => void quit()} />
      )}
      {ready && screen === "end" && match && (
        <EndScreen match={match} me={me} result={result} api={api} profile={profile} onProfile={setProfile} onResult={setResult} onBack={() => void backToTitle()} onLadder={() => setPanel("ladder")} onNextStage={() => void nextStage()} />
      )}
      {tutorial && screen === "game" && match && client && (
        <Tutorial
          match={match}
          me={client.me}
          onPause={setTutPause}
          onDone={() => {
            markTutorialSeen();
            setTutorial(false);
            setForceTutorial(false);
          }}
        />
      )}
      {panel === "ladder" && <LadderPanel api={api} profile={profile} onEditName={() => setPanel("settings")} onClose={() => setPanel(null)} />}
      {panel === "champions" && profile && <ChampionsPanel api={api} profile={profile} onBought={setProfile} onClose={() => setPanel(null)} />}
      {panel === "store" && profile && <ShopPanel api={api} profile={profile} onProfile={setProfile} onClose={() => setPanel(null)} />}
      {panel === "daily" && profile && <DailyPanel api={api} profile={profile} onProfile={setProfile} onClose={() => setPanel(null)} />}
      {panel === "expIntro" && (
        <ExpeditionIntro
          tutorialDone={tutorialSeen()}
          onTutorial={() => {
            markExpIntroSeen();
            setPanel(null);
            setForceTutorial(true);
            practice(true);
          }}
          onGo={() => {
            markExpIntroSeen();
            setPanel(null);
            void expedition();
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "help" && (
        <HelpPanel
          onClose={() => setPanel(null)}
          onTutorial={() => {
            setPanel(null);
            setForceTutorial(true);
            practice(true);
          }}
        />
      )}
      {panel === "settings" && (
        <SettingsPanel
          api={api}
          profile={profile}
          onSaved={(p) => {
            setProfile(p);
            setPanel(null);
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {!loadingGone && (
        <LoadingScreen
          progress={loaded}
          ready={ready}
          leaving={started}
          onStart={() => {
            if (started) return;
            setStarted(true);
            sfx.play("click");
            trackEvent("tap_start");
            window.setTimeout(() => setLoadingGone(true), 500);
          }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
      {funnelAsked() && <FunnelView api={api} />}
    </div>
  );
}
