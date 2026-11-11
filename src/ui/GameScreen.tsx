import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { sfx } from "../game/audio/sfx";
import { errorText, itemName, stageLabel, t, traitEffect, traitName, unitName } from "../game/i18n";
import { TACTICS, traits, type Tactic } from "../game/rules/battle";
import { MAX_ITEMS } from "../game/rules/items";
import {
  BAN_MS, BATTLE_HOLD_MS, CHAMPIONS, PICK_MS, PICK_ORDER, PLAN_MS, battleLength, mayBan, mayPick, picker, player, rejoinLeft, setsToWin, suggest, taken, teamBoard, teamOf,
  type Action, type MatchState, type PlayerState,
} from "../game/rules/match";
import { CLASSES, MELEE_REACH, TRAIT_STEPS, unitDef, type Trait, type UnitDef } from "../game/rules/units";
import { itemIcon, type BackgroundName } from "../game/view/assets";
import type { FieldView } from "../game/view/FieldView";
import type { Profile } from "../game/rules/service";
import type { MatchClient } from "../net/client";
import { errorCode } from "../net/client";
import { MasteryStars } from "./Content";
import { Emblem } from "./Emblem";
import { FitName } from "./FitName";
import { Icon, Price } from "./Icons";
import { ItemInfo, UnitInfo } from "./Info";
import { Portrait } from "./Portrait";

interface Props {
  client: MatchClient;
  match: MatchState;
  view: FieldView;
  // For the viewer's champion mastery on the draft cards.
  profile: Profile | null;
  onToast(message: string): void;
  onQuit(): void;
}

// One backdrop per set.
export function realmForRound(round: number): BackgroundName {
  return round <= 1 ? "midgard" : round === 2 ? "niflheim" : "muspelheim";
}

type Focus = { kind: "unit"; id: string; items: string[] } | { kind: "item"; id: string } | null;

// For info that shows only while the pointer is on something: a mouse hovering over it, or a finger
// held down on it. Lifting the finger (or moving the mouse away) puts the info away again; a touch
// screen has no hover to leave, so plain mouse-enter handlers would leave the info up.
function whilePointed(show: () => void, hide: () => void) {
  return {
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType === "mouse") show();
    },
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType !== "mouse") show();
    },
    onPointerUp: (e: PointerEvent) => {
      if (e.pointerType !== "mouse") hide();
    },
    onPointerCancel: hide,
    onPointerLeave: hide,
  };
}

function phaseTotal(m: MatchState): number {
  if (m.phase === "ban") return BAN_MS / 1000;
  if (m.phase === "pick") return PICK_MS / 1000;
  if (m.phase === "plan") return PLAN_MS / 1000;
  const f = m.fights[m.fights.length - 1];
  return f ? battleLength(f.ticks) / 1000 : 30;
}

export function GameScreen({ client, match, view, profile, onToast, onQuit }: Props) {
  const me = player(match, client.me);
  const myTeam: 0 | 1 = me?.team ?? 0;
  const [now, setNow] = useState(client.now());
  const [focus, setFocus] = useState<Focus>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [banner, setBanner] = useState<{ id: number; text: string; sub?: string } | null>(null);
  const counter = useRef(0);
  const matchRef = useRef(match);
  matchRef.current = match;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(client.now()), 250);
    return () => window.clearInterval(timer);
  }, [client]);

  // An info box closes by itself after a while.
  useEffect(() => {
    if (!focus) return;
    const timer = window.setTimeout(() => setFocus(null), 6000);
    return () => window.clearTimeout(timer);
  }, [focus]);

  const announce = (text: string, sub?: string) => {
    const id = ++counter.current;
    setBanner({ id, text, sub });
    window.setTimeout(() => setBanner((b) => (b?.id === id ? null : b)), 1500);
  };

  const send = (action: Action) => {
    client.act(action).catch((e: unknown) => {
      onToast(errorText(errorCode(e)));
      sfx.play("error");
    });
  };

  // Phase banners.
  const phaseKey = `${match.phase}:${match.round}`;
  const lastPhase = useRef("");
  useEffect(() => {
    if (lastPhase.current === phaseKey) return;
    const first = lastPhase.current === "";
    lastPhase.current = phaseKey;
    if (first && match.phase !== "ban") return;
    if (match.phase === "ban") announce(t("draftStart"), t("yourBan"));
    else if (match.phase === "plan") announce(`${t("setWord")} ${match.round}`, t("planTitle"));
    else if (match.phase === "battle") {
      announce(t("battleSet"));
      sfx.play("click");
    }
    setFocus(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseKey]);

  // My turn to pick: a sound.
  const myTurn = match.phase === "pick" && picker(match)?.id === client.me;
  useEffect(() => {
    if (myTurn) sfx.play("merge");
  }, [myTurn, match.pickTurn]);

  // The field: the hall during the draft, the coming set's battlefield (empty) while planning, the
  // fight in battle. Champions first appear in their battle places, so nobody jumps when it starts.
  useEffect(() => {
    if (match.phase === "ban" || match.phase === "pick") view.showBackdrop("hall", 0.62);
    if (match.phase === "plan") view.showBackdrop(realmForRound(match.round), 0.45);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.phase, match.round, view]);

  const battleKey = match.phase === "battle" ? `${match.id}:${match.round}` : "";
  useEffect(() => {
    if (!battleKey) return;
    const m = matchRef.current;
    const fight = m.fights[m.fights.length - 1];
    if (!fight) return;
    const startedAt = m.endsAt - battleLength(fight.ticks);
    const skip = Math.max(0, client.now() - startedAt);
    // Everyone watches the fight at the server's pace: no speed-up, or one player's replay would end early.
    view.speed = 1;
    view.playBattle(realmForRound(m.round), fight.left, fight.right, fight.seed, () => undefined, myTeam, BATTLE_HOLD_MS, skip, player(m, client.me)?.champs ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battleKey, view, client]);

  // The set's result: a fanfare or a groan once the replay has played out.
  const finished = match.phase === "battle" && view.finished;
  useEffect(() => {
    if (!finished) return;
    const f = matchRef.current.fights[matchRef.current.fights.length - 1];
    if (f) sfx.play(f.winner === myTeam ? "win" : "lose");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, battleKey]);

  const left = Math.max(0, Math.ceil((match.endsAt - now) / 1000));
  const total = phaseTotal(match);
  const fight = match.fights[match.fights.length - 1];
  const draft = match.phase === "ban" || match.phase === "pick";
  const chip =
    match.phase === "ban" ? { cls: "ban", icon: "skull" as const, text: t("phaseBan") }
    : match.phase === "pick" ? { cls: "prep", icon: "hourglass" as const, text: t("phasePick") }
    : match.phase === "plan" ? { cls: "prep", icon: "hourglass" as const, text: t("phaseShop") }
    : { cls: "fight", icon: "sword" as const, text: t("phaseBattle") };
  const ourScore = match.score[myTeam];
  const theirScore = match.score[myTeam === 0 ? 1 : 0];

  return (
    <div className="game duel">
      <header className="topbar" data-tut="top">
        <div className="round-block">
          {match.mode === "expedition" ? (
            <span className="round expedition-round">{t("expedition")} <b>{stageLabel(match.stage ?? 1)}</b></span>
          ) : (
            <span className="round">{t("setWord")} <b>{Math.max(1, match.round)}</b></span>
          )}
          <span className={`phase-chip ${chip.cls}`}><Icon name={chip.icon} size={12} />{chip.text}</span>
        </div>
        <div className={`timer${left <= 5 && match.phase !== "battle" ? " urgent" : ""}${match.phase === "battle" ? " battle" : ""}`} data-tut="timer">
          <i style={{ width: `${Math.min(100, (left / total) * 100)}%` }} className={left <= 5 ? "low" : ""} />
          <span>{left}<small>s</small></span>
        </div>
        <div className="scoreboard" data-tut="score">
          <span className="sb-team us">{t("ourTeam")}</span>
          <span className="sb-pips">{Array.from({ length: setsToWin(match) }, (_, i) => <i key={i} className={ourScore > i ? "on us" : ""} />)}</span>
          <b className="sb-num">{ourScore} : {theirScore}</b>
          <span className="sb-pips">{Array.from({ length: setsToWin(match) }, (_, i) => <i key={i} className={theirScore > i ? "on them" : ""} />)}</span>
          <span className="sb-team them">{t("theirTeam")}</span>
        </div>
        {match.phase === "plan" && me && (
          // The item given: nothing left to do, so Ready calls for a press.
          <button className={`btn small ready-btn${me.ready ? " on" : me.offer.length === 0 ? " gold go" : ""}`} data-tut="ready" onClick={() => send({ t: "ready" })} disabled={me.ready}>
            {me.ready ? t("waiting") : t("ready")}
          </button>
        )}
        <button className="btn tiny" onClick={() => setConfirmQuit(true)}>{t("quit")}</button>
      </header>

      {draft && me && <DraftBoard match={match} me={me} mastery={profile?.mastery ?? {}} onSend={send} onFocus={setFocus} />}

      {match.phase === "plan" && me && <PlanBoard match={match} me={me} onSend={send} onFocus={setFocus} />}

      {match.phase === "battle" && fight && (
        <>
          <div className="versus">
            <span className="me">{t("ourTeam")} <TacticTags players={teamOf(match, myTeam)} /></span>
            <em>{t("vs")}</em>
            <span className="them"><TacticTags players={teamOf(match, myTeam === 0 ? 1 : 0)} /> {t("theirTeam")}</span>
          </div>
          <BattleSide match={match} team={myTeam} me={client.me} hidden={view.finished} side="us" />
          <BattleSide match={match} team={myTeam === 0 ? 1 : 0} me={client.me} hidden={view.finished} side="them" />
          {view.finished && (
            <div className={`verdict ${fight.winner === myTeam ? "won" : "lost"}`}>
              {fight.winner === myTeam ? t("setWin") : t("setLose")}
              {/* The score counts this set only once its hold is over; the verdict shows it already. */}
              <small className="verdict-score">{match.score[myTeam] + (fight.winner === myTeam ? 1 : 0)} : {match.score[myTeam === 0 ? 1 : 0] + (fight.winner === myTeam ? 0 : 1)}</small>
            </div>
          )}
          {view.finished && <DamageBoard view={view} />}
        </>
      )}

      {focus && match.phase !== "battle" && (
        <div className={`focus${draft ? " draft-focus" : ""}`}>
          {focus.kind === "unit" && <UnitInfo id={focus.id} star={1} items={focus.items} />}
          {focus.kind === "item" && <ItemInfo id={focus.id} />}
        </div>
      )}

      {banner && (
        <div className="banner" key={banner.id}>
          <b>{banner.text}</b>
          {banner.sub && <span>{banner.sub}</span>}
        </div>
      )}

      {confirmQuit && (
        <div className="modal">
          <div className="panel small-panel">
            <h2>{t("quit")}</h2>
            <p>{t("quitConfirm")}</p>
            <div className="row">
              <button className="btn" onClick={() => setConfirmQuit(false)}>{t("keepPlaying")}</button>
              <button className="btn danger" onClick={onQuit}>{t("quit")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- draft (ban and pick)

function CoachCard({ match, p, me, side }: { match: MatchState; p: PlayerState; me: string; side: "us" | "them" }) {
  const turn = picker(match)?.id === p.id;
  const seat = match.players.indexOf(p);
  const ownTurns = PICK_ORDER.filter((s) => s === seat).length;
  return (
    <div className={`coach ${side}${p.id === me ? " me" : ""}${turn ? " turn" : ""}${p.surrendered ? " out" : ""}`}>
      <div className="coach-head">
        <FitName className="coach-name" text={p.name} width={88} max={13} min={10} />
        {p.id === me && <em className="pl-me">{t("you")}</em>}
        {p.rec ? <em className="coach-bot rec" title={t("recordHint")}>{t("recordTag")}</em> : p.bot && <em className="coach-bot">BOT</em>}
      </div>
      <div className="coach-picks">
        {Array.from({ length: ownTurns }, (_, i) => {
          const id = p.champs[i];
          const live = turn && i === p.champs.length;
          const def = id ? unitDef(id) : undefined;
          return (
            <div key={i} className={`coach-pick${id ? " filled" : ""}${live ? " live" : ""}`}>
              <span className="coach-slot">{id ? <Portrait id={id} width={56} height={52} scale={1} bust /> : <b>?</b>}</span>
              <span className="coach-pick-text">
                <b>{id ? unitName(id) : live ? t("pickingNow") : "—"}</b>
                {def && <em className={`role-${def.cls}`}>{traitName(def.cls)}</em>}
              </span>
            </div>
          );
        })}
      </div>
      <div className="coach-ban">
        <span>{t("phaseBan")}</span>
        {p.ban ? <span className="coach-ban-slot"><Portrait id={p.ban} width={22} height={20} scale={1} bust /></span> : <span className="coach-ban-slot empty" />}
      </div>
      {turn && <div className="coach-turn">{t("pickingNow")}</div>}
      {p.gone && !p.surrendered && !p.bot && <div className="coach-away">{t("awayFor")} {rejoinLeft(p, Date.now())}s</div>}
      {p.surrendered && <div className="coach-away out">{t("surrenderedWord")}</div>}
    </div>
  );
}

function DraftBoard({ match, me, mastery, onSend, onFocus }: { match: MatchState; me: PlayerState; mastery: Record<string, number>; onSend(a: Action): void; onFocus(f: Focus): void }) {
  const [role, setRole] = useState<Trait | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const gone = taken(match);
  const banned = new Set(match.bans);
  const isBan = match.phase === "ban";
  const myTurn = !isBan && picker(match)?.id === me.id;
  const canAct = isBan ? !me.ban : myTurn;
  const us = teamOf(match, me.team);
  const them = teamOf(match, me.team === 0 ? 1 : 0);
  const current = picker(match);
  const tips = canAct ? suggest(match, me) : [];
  // Picks are from the champions this coach owns, or any while none of them is open (borrowed).
  const owns = new Set(me.own ?? CHAMPIONS);
  const borrowing = !isBan && Boolean(me.own) && !me.own?.some((id) => !gone.has(id));
  // Shown: during the ban, what the enemy team could pick (and the bans so far); during picks, only what
  // this coach owns (everything when borrowing), taken ones greyed out.
  const shown = (id: string) => (isBan ? gone.has(id) || mayBan(match, me, id) : owns.has(id) || borrowing);
  const list = CHAMPIONS.filter(shown).map((id) => unitDef(id)).filter((d): d is UnitDef => Boolean(d)).filter((u) => !role || u.cls === role);
  const tipOf = (id: string) => tips.find((x) => x.id === id);
  useEffect(() => setChosen(null), [match.phase, match.pickTurn]);
  const confirm = () => {
    if (!chosen || !canAct || gone.has(chosen) || (isBan ? !mayBan(match, me, chosen) : !mayPick(match, me, chosen))) return;
    onSend(isBan ? { t: "ban", id: chosen } : { t: "pick", id: chosen });
    sfx.play(isBan ? "cast" : "buy");
    setChosen(null);
  };
  const ourTraits = traits(us.flatMap((p) => p.champs).map((id) => ({ id, star: 1 })));
  const def = chosen ? unitDef(chosen) : undefined;
  return (
    <div className="draft-board">
      <aside className="draft-side us" data-tut="team-us">
        <div className="side-title us">{t("ourTeam")}</div>
        {us.map((p) => <CoachCard key={p.id} match={match} p={p} me={me.id} side="us" />)}
        {ourTraits.length > 0 && (
          <div className="side-traits">
            {ourTraits.slice(0, 4).map((s) => (
              <span key={s.trait} className={`mini-trait lv${Math.min(3, s.level)}`}><Emblem trait={s.trait} size={12} />{traitName(s.trait)} {s.count}</span>
            ))}
          </div>
        )}
      </aside>

      <section className="draft-center" data-tut="draft-center">
        <div className={`draft-call${canAct ? " live" : ""}`} data-tut="draft-call">
          {isBan ? (me.ban ? t("banDone") : t("yourBan")) : myTurn ? t("yourPick") : <><b>{current?.name}</b> {t("pickingNow")}</>}
          {myTurn && borrowing && <em className="borrow-note">{t("borrowWord")}</em>}
        </div>
        <div className="draft-filters">
          <button className={`hp-fchip${!role ? " on" : ""}`} onClick={() => setRole(null)}>{t("allRoles")}</button>
          {(CLASSES as Trait[]).map((tr) => (
            <button key={tr} className={`hp-fchip role-chip${role === tr ? " on" : ""}`} onClick={() => setRole(role === tr ? null : tr)}>
              <Emblem trait={tr} size={12} />{traitName(tr)}
            </button>
          ))}
        </div>
        <div className="champ-grid" data-tut="champs">
          {list.map((u) => {
            const isBanned = banned.has(u.id);
            const isTaken = gone.has(u.id) && !isBanned;
            const tip = tipOf(u.id);
            return (
              <button
                key={u.id}
                className={`champ role-${u.cls}${chosen === u.id ? " on" : ""}${isBanned ? " banned" : ""}${isTaken ? " taken" : ""}${tip ? " rec" : ""}`}
                disabled={isBanned || isTaken}
                onClick={() => { setChosen(u.id); sfx.play("click"); }}
                {...whilePointed(() => onFocus({ kind: "unit", id: u.id, items: [] }), () => onFocus(null))}
              >
                <span className="champ-art"><Portrait id={u.id} width={78} height={60} scale={1} /></span>
                <span className={`champ-name${unitName(u.id).length > 7 ? " long" : ""}${unitName(u.id).length > 13 ? " xlong" : ""}`}>{unitName(u.id)}</span>
                <span className="champ-role"><Emblem trait={u.cls} size={11} />{traitName(u.cls)}</span>
                <span className="champ-origin"><Emblem trait={u.origin} size={11} /></span>
                {tip && <span className={`champ-tip${isBan ? " ban" : ""}`}>{t("recommend")}</span>}
                {owns.has(u.id) && <span className="champ-mastery"><MasteryStars xp={mastery[u.id] ?? 0} size={5} /></span>}
                {isBanned && <span className="champ-x">{t("bannedWord")}</span>}
                {isTaken && <span className="champ-x taken">{t("takenWord")}</span>}
              </button>
            );
          })}
        </div>
        <div className="draft-confirm" data-tut="tips">
          {def ? (
            <span className="dc-who">
              <b>{unitName(def.id)}</b>
              <span>{traitName(def.origin)} · {traitName(def.cls)} · {def.range > MELEE_REACH ? t("ranged") : t("melee")}</span>
              {tipOf(def.id) && <em className="dc-tip">{t("recommend")}: {t(`reason_${tipOf(def.id)?.reason}` as never)}</em>}
            </span>
          ) : (
            <span className="dc-who dim">
              {canAct && tips.length > 0 ? (
                <span className="dc-tips">
                  {t(isBan ? "recommendBan" : "recommendPick")}: {tips.map((x) => <button key={x.id} className="dc-tip-btn" onClick={() => setChosen(x.id)} {...whilePointed(() => onFocus({ kind: "unit", id: x.id, items: [] }), () => onFocus(null))}>{unitName(x.id)} <em>{t(`reason_${x.reason}` as never)}</em></button>)}
                </span>
              ) : canAct ? (isBan ? t("yourBan") : t("yourPick")) : ""}
            </span>
          )}
          <button className={`btn ${isBan ? "danger" : "gold"} dc-btn`} disabled={!chosen || !canAct} onClick={confirm}>
            {isBan ? t("doBan") : t("doPick")}
          </button>
        </div>
      </section>

      <aside className="draft-side them" data-tut="team-them">
        <div className="side-title them">{t("theirTeam")}</div>
        {them.map((p) => <CoachCard key={p.id} match={match} p={p} me={me.id} side="them" />)}
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- set preparation

function PlanBoard({ match, me, onSend, onFocus }: { match: MatchState; me: PlayerState; onSend(a: Action): void; onFocus(f: Focus): void }) {
  const [pick, setPick] = useState<number | null>(null);
  const [hoverTactic, setHoverTactic] = useState<Tactic | null>(null);
  useEffect(() => setPick(null), [match.round]);
  const us = teamOf(match, me.team);
  const mate = us.find((p) => p.id !== me.id);
  const them = teamOf(match, me.team === 0 ? 1 : 0);
  const syn = traits(us.flatMap((p) => p.champs.map((id) => ({ id, star: 1 }))));
  const equipTo = (champ: number) => {
    if (pick === null) return;
    onSend({ t: "item", i: pick, champ });
    sfx.play("buy");
    setPick(null);
  };
  return (
    <div className="plan-board">
      <section className="plan-mine" data-tut="equip">
        <div className="plan-title">{t("myChamps")}</div>
        <div className="plan-champs">
          {me.champs.map((id, i) => {
            const gear = me.gear[i] ?? [];
            const full = gear.length >= MAX_ITEMS;
            return (
              <button key={id} className={`plan-champ${pick !== null && !full ? " can" : ""}`} onClick={() => equipTo(i)} onMouseEnter={() => onFocus({ kind: "unit", id, items: gear })}>
                <span className="plan-art"><Portrait id={id} width={92} height={80} scale={1.5} /></span>
                <span className="plan-name">{unitName(id)}</span>
                <span className="plan-gear">
                  {Array.from({ length: MAX_ITEMS }, (_, k) => <i key={k} className={gear[k] ? "has" : ""} style={gear[k] ? itemIcon(gear[k]) : undefined} onMouseEnter={(e) => { if (gear[k]) { e.stopPropagation(); onFocus({ kind: "item", id: gear[k] }); } }} />)}
                </span>
                {pick !== null && !full && <span className="plan-equip">{t("equipTo")}</span>}
              </button>
            );
          })}
        </div>
        <div className="plan-tactic" data-tut="tactic">
          <div className="plan-sub">{t("tacticTitle")}</div>
          <div className="tactic-row">
            {TACTICS.map((tc) => (
              <button key={tc} className={`tactic t-${tc}${me.tactic === tc ? " on" : ""}`} onClick={() => { onSend({ t: "tactic", id: tc }); sfx.play("click"); }} onMouseEnter={() => setHoverTactic(tc)} onMouseLeave={() => setHoverTactic(null)}>
                <b>{t(`tactic_${tc}` as never)}</b>
              </button>
            ))}
          </div>
          <div className={`tactic-note${hoverTactic && hoverTactic !== me.tactic ? " preview" : ""}`}>
            {hoverTactic && hoverTactic !== me.tactic && <b>{t(`tactic_${hoverTactic}` as never)}: </b>}
            {t(`tacticText_${hoverTactic ?? me.tactic}` as never)}
          </div>
        </div>
        <div className="plan-supply" data-tut="supply">
          <div className="plan-sub">{me.offer.length ? t("supply") : t("supplyDone")}</div>
          <div className="supply-row">
            {me.offer.map((id, i) => (
              <button key={id + i} className={`supply${pick === i ? " on" : ""}`} onClick={() => { setPick(pick === i ? null : i); onFocus({ kind: "item", id }); sfx.play("click"); }} onMouseEnter={() => onFocus({ kind: "item", id })}>
                <i style={itemIcon(id)} />
                <span>{itemName(id)}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <aside className="plan-side" data-tut="plan-side">
        <div className="side-title us">{t("ourTeam")}</div>
        {mate && <TeamRow p={mate} onFocus={onFocus} />}
        <div className="plan-syn">
          <div className="plan-sub">{t("teamSynergy")}</div>
          {syn.length === 0 && <span className="dim">—</span>}
          {syn.slice(0, 6).map((s) => {
            const next = TRAIT_STEPS[s.trait].find((n) => n > s.count);
            return (
              <span key={s.trait} className={`mini-trait lv${Math.min(3, s.level)}`}>
                <Emblem trait={s.trait} size={12} />{traitName(s.trait)} <b>{next ? `${s.count}/${next}` : s.count}</b>
              </span>
            );
          })}
        </div>
        <div className="side-title them">{t("theirTeam")}</div>
        {them.map((p) => <TeamRow key={p.id} p={p} onFocus={onFocus} />)}
      </aside>
    </div>
  );
}

function TeamRow({ p, onFocus }: { p: PlayerState; onFocus(f: Focus): void }) {
  return (
    <div className="team-row">
      <FitName className="team-coach" text={p.name} width={70} max={12} min={10} />
      {p.champs.map((id, i) => (
        <span key={id} className="team-champ" onMouseEnter={() => onFocus({ kind: "unit", id, items: p.gear[i] ?? [] })}>
          <Portrait id={id} width={40} height={36} scale={1} bust />
          <span className="team-gear">{(p.gear[i] ?? []).map((g, k) => <i key={k} style={itemIcon(g)} />)}</span>
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- battle

function TacticTags({ players }: { players: PlayerState[] }) {
  return (
    <>
      {players.map((p) => (
        <i key={p.id} className={`tactic-tag t-${p.tactic}`}>{t(`tactic_${p.tactic as Tactic}` as never)}</i>
      ))}
    </>
  );
}

// One team beside the fight: its active synergies (hovering one shows what it does), then its four
// champions with the items each carries. The viewer's own champions are marked.
function BattleSide({ match, team, me, hidden, side }: { match: MatchState; team: 0 | 1; me: string; hidden: boolean; side: "us" | "them" }) {
  const [open, setOpen] = useState<Trait | null>(null);
  if (hidden) return null;
  const active = traits(teamBoard(match, team)).filter((s) => s.level > 0);
  return (
    <aside className={`traits battle-traits ${side}`}>
      <div className={`side-title ${side}`}>{side === "us" ? t("ourTeam") : t("theirTeam")}</div>
      {active.length > 0 && (
        <div className="syn-row">
          {active.slice(0, 6).map((s) => (
            <span
              key={s.trait}
              className={`syn-chip lv${Math.min(3, s.level)}${open === s.trait ? " on" : ""}`}
              onMouseEnter={() => setOpen(s.trait)}
              onMouseLeave={() => setOpen(null)}
              onClick={() => setOpen(open === s.trait ? null : s.trait)}
            >
              <Emblem trait={s.trait} size={12} />
              <b>{s.count}</b>
            </span>
          ))}
          {open && (
            <span className="trait-pop">
              <b>{traitName(open)}</b> {traitEffect(open)}
            </span>
          )}
        </div>
      )}
      <div className="roster">
        {teamOf(match, team).map((p) => p.champs.map((id, i) => (
          <div key={id} className={`roster-row${p.id === me ? " mine" : ""}`}>
            <span className="roster-face"><Portrait id={id} width={24} height={22} scale={1} bust /></span>
            <span className="roster-text">
              <span className="roster-name">
                {p.id === me && <i className="roster-mark" />}
                <FitName text={unitName(id)} width={p.id === me ? 70 : 76} max={11} min={9} />
              </span>
            </span>
            <span className="roster-gear">
              {(p.gear[i] ?? []).map((g, k) => <i key={k} style={itemIcon(g)} />)}
            </span>
          </div>
        )))}
      </div>
    </aside>
  );
}

// After a fight: my side's champions by damage dealt, the top one as MVP.
function DamageBoard({ view }: { view: FieldView }) {
  const mine = view.battleStats().filter((s) => s.side === view.viewerSide).sort((a, b) => b.damage - a.damage).slice(0, 4);
  const top = mine[0]?.damage ?? 0;
  if (mine.length === 0 || top === 0) return null;
  return (
    <div className="dmg-board">
      <div className="label">{t("damageDealt")}</div>
      {mine.map((s, i) => (
        <div key={i} className={`dmg-row${i === 0 ? " top" : ""}`}>
          {i === 0 ? <span className="mvp">{t("mvp")}</span> : <span className="dmg-rank">{i + 1}</span>}
          <FitName className="dmg-name" text={unitName(s.id)} width={92} max={13} min={10} />
          <span className="dmg-bar"><i style={{ width: `${(s.damage / top) * 100}%` }} /></span>
          <b>{s.damage}</b>
        </div>
      ))}
    </div>
  );
}
