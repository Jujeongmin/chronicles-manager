import { useEffect, useMemo, useRef, useState } from "react";
import { sfx } from "../game/audio/sfx";
import { errorText, itemName, skillText, t, traitName, unitName } from "../game/i18n";
import { BOARD_SLOTS, traits, type Piece, type Team } from "../game/rules/battle";
import { isComponent } from "../game/rules/items";
import {
  BATTLE_HOLD_MS, BENCH_SLOTS, MAX_LEVEL, PVE_ROUNDS, REROLL_COST, XP_COST, alive, battleLength, boardCap, boardCount, player, xpToNext,
  type Action, type Fight, type MatchState, type Place,
} from "../game/rules/match";
import { TRAIT_STEPS, sellValue, unitDef, type Cost, type Trait } from "../game/rules/units";
import { itemIcon, type BackgroundName } from "../game/view/assets";
import { SEAT_H, SEAT_W, shopSeat, type FieldView } from "../game/view/FieldView";
import type { MatchClient } from "../net/client";
import { errorCode } from "../net/client";
import { Emblem } from "./Emblem";
import { FitName } from "./FitName";
import { Icon, Price } from "./Icons";
import { ItemInfo, TraitInfo, UnitInfo } from "./Info";
import { Portrait } from "./Portrait";

interface Props {
  client: MatchClient;
  match: MatchState;
  view: FieldView;
  onToast(message: string): void;
  onQuit(): void;
}

export function realmForRound(round: number): BackgroundName {
  if (round <= 8) return "midgard";
  if (round <= 16) return "niflheim";
  return "muspelheim";
}

type DragFrom = Place | { zone: "shop"; i: number } | { zone: "item"; i: number };

interface Drag {
  from: DragFrom;
  id: string;
  x: number;
  y: number;
  sx: number;
  sy: number;
  active: boolean;
}

type Focus = { kind: "unit"; piece: Piece } | { kind: "card"; id: string } | { kind: "item"; id: string } | { kind: "trait"; trait: Trait } | null;



function samePlace(a: DragFrom | null, b: Place): boolean {
  return Boolean(a && a.zone === b.zone && a.i === b.i);
}

function myFight(m: MatchState, me: string): { fight: Fight; side: 0 | 1 } | null {
  for (const f of m.fights) {
    if (f.a === me) return { fight: f, side: 0 };
    if (f.b === me && !f.ghost) return { fight: f, side: 1 };
  }
  return m.fights[0] ? { fight: m.fights[0], side: 0 } : null;
}

export function GameScreen({ client, match, view, onToast, onQuit }: Props) {
  const me = player(match, client.me);
  const [now, setNow] = useState(client.now());
  const [scout, setScout] = useState<string | null>(null);
  const [selected, setSelected] = useState<DragFrom | null>(null);
  const [focus, setFocus] = useState<Focus>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [speed, setSpeed] = useState(1);
  const dragRef = useRef<Drag | null>(null);
  const swallowClick = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const matchRef = useRef(match);
  matchRef.current = match;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(client.now()), 250);
    return () => window.clearInterval(timer);
  }, [client]);

  // An info box closes by itself after a while, so it never keeps covering the board's top row.
  useEffect(() => {
    if (!focus) return;
    const timer = window.setTimeout(() => setFocus(null), 6000);
    return () => window.clearTimeout(timer);
  }, [focus]);

  // ---------------------------------------------------------------- feedback

  const [floats, setFloats] = useState<{ id: number; text: string; kind: "gold" | "hp"; up: boolean }[]>([]);
  const [banner, setBanner] = useState<{ id: number; text: string; sub?: string } | null>(null);
  const [hurt, setHurt] = useState(0);
  const seen = useRef<{ gold: number; hp: number; level: number; stars: Map<string, number>; phase: string; round: number } | null>(null);
  const counter = useRef(0);

  const float = (text: string, kind: "gold" | "hp", up: boolean) => {
    const id = ++counter.current;
    setFloats((list) => [...list.slice(-4), { id, text, kind, up }]);
    window.setTimeout(() => setFloats((list) => list.filter((f) => f.id !== id)), 1000);
  };
  const announce = (text: string, sub?: string) => {
    const id = ++counter.current;
    setBanner({ id, text, sub });
    window.setTimeout(() => setBanner((b) => (b?.id === id ? null : b)), 1500);
  };

  // Compares each new state of my seat with the last one and turns the differences into feedback.
  useEffect(() => {
    if (!me) return;
    const stars = new Map<string, number>();
    const where = new Map<string, number>();
    me.board.forEach((q, slot) => {
      if (!q || q.star < 2) return;
      stars.set(`${q.id}:${q.star}`, (stars.get(`${q.id}:${q.star}`) ?? 0) + 1);
      where.set(`${q.id}:${q.star}`, slot);
    });
    for (const q of me.bench) if (q && q.star >= 2) stars.set(`${q.id}:${q.star}`, (stars.get(`${q.id}:${q.star}`) ?? 0) + 1);
    const before = seen.current;
    seen.current = { gold: me.gold, hp: me.hp, level: me.level, stars, phase: match.phase, round: match.round };
    if (!before) return;
    if (me.gold !== before.gold) float(`${me.gold > before.gold ? "+" : ""}${me.gold - before.gold}`, "gold", me.gold > before.gold);
    if (me.hp < before.hp) {
      float(`-${before.hp - me.hp}`, "hp", false);
      setHurt(Date.now());
    }
    if (match.phase !== before.phase || match.round !== before.round) {
      if (match.phase === "battle") announce(PVE_ROUNDS.includes(match.round) ? t("raidStart") : t("battleStart"));
      else if (match.phase === "shop") announce(`${t("round")} ${match.round}`, t("shopPhase"));
    }
    if (me.level > before.level) {
      announce(t("levelUp"), `${t("fieldMore")} ${me.level}`);
      sfx.play("merge");
    }
    for (const [key, n] of stars) {
      if (n <= (before.stars.get(key) ?? 0)) continue;
      const [id, star] = key.split(":");
      announce(`${"★".repeat(Number(star))} ${t("starUp")}`, unitName(id));
      sfx.play("merge");
      const slot = where.get(key);
      if (slot !== undefined) view.flashSlot(slot);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match]);

  // Players whose HP just dropped flash in the list for a moment.
  const lastHp = useRef(new Map<string, number>());
  const [hitIds, setHitIds] = useState<string[]>([]);
  useEffect(() => {
    const hit: string[] = [];
    for (const p of match.players) {
      const before = lastHp.current.get(p.id);
      if (before !== undefined && p.hp < before) hit.push(p.id);
      lastHp.current.set(p.id, p.hp);
    }
    if (hit.length === 0) return;
    setHitIds(hit);
    const timer = window.setTimeout(() => setHitIds([]), 700);
    return () => window.clearTimeout(timer);
  }, [match]);

  // A bought card's slot flashes; a picked draft card pops before the pick is sent.
  const [boughtSlot, setBoughtSlot] = useState(-1);
  const flashBuy = (i: number) => {
    setBoughtSlot(i);
    window.setTimeout(() => setBoughtSlot((s) => (s === i ? -1 : s)), 380);
  };
  const [chosen, setChosen] = useState<number | null>(null);
  const pickDraft = (i: number) => {
    if (chosen !== null) return;
    setChosen(i);
    sfx.play("buy");
    window.setTimeout(() => {
      send({ t: "pick", i });
      setChosen(null);
    }, 280);
  };

  // A synergy reaching a new step gets a banner and its row pops.
  const [popTrait, setPopTrait] = useState<string | null>(null);
  const traitLevels = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    if (!me) return;
    const now = new Map(traits(me.board).map((s) => [s.trait, s.level] as const));
    const before = traitLevels.current;
    traitLevels.current = now;
    if (!before) return;
    for (const s of traits(me.board)) {
      if (s.level > (before.get(s.trait) ?? 0)) {
        announce(t("synergyOn"), `${traitName(s.trait)} ${s.count}`);
        setPopTrait(s.trait);
        window.setTimeout(() => setPopTrait((x) => (x === s.trait ? null : x)), 900);
        break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me ? JSON.stringify(me.board.map((q) => q?.id ?? "")) : ""]);

  // The last five seconds of a shop tick.
  const leftNow = Math.max(0, Math.ceil((match.endsAt - now) / 1000));
  useEffect(() => {
    if (match.phase === "shop" && leftNow > 0 && leftNow <= 5) sfx.play("click");
  }, [leftNow, match.phase]);

  const send = (action: Action) => {
    client.act(action).catch((e: unknown) => {
      onToast(errorText(errorCode(e)));
      sfx.play("error");
    });
  };

  // What the field shows: in the shop, my board (or a scouted one); in battle, my fight.
  const scoutedBoard = scout ? player(match, scout)?.board : null;
  const shownBoard: Team | null = match.phase === "shop" ? (scoutedBoard ?? me?.board ?? null) : null;
  const boardKey = shownBoard ? JSON.stringify(shownBoard) : "";
  useEffect(() => {
    if (match.phase === "shop" && shownBoard) view.showBoard({ board: shownBoard });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.phase, boardKey, view]);

  const battleKey = match.phase === "battle" ? `${match.id}:${match.round}` : "";
  useEffect(() => {
    if (!battleKey) return;
    const m = matchRef.current;
    const mine = myFight(m, client.me);
    if (!mine) return;
    const startedAt = m.endsAt - battleLength(m.fights);
    const skip = Math.max(0, client.now() - startedAt);
    view.speed = 1;
    setSpeed(1);
    view.playBattle(realmForRound(m.round), mine.fight.left, mine.fight.right, mine.fight.seed, () => undefined, mine.side, BATTLE_HOLD_MS, skip);
    setScout(null);
    setSelected(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battleKey, view, client]);

  // ---------------------------------------------------------------- drag and drop

  const stagePoint = (e: { clientX: number; clientY: number }) => {
    const stage = rootRef.current?.closest(".stage")?.getBoundingClientRect();
    if (!stage) return { x: 0, y: 0 };
    const k = stage.width / 960;
    return { x: (e.clientX - stage.left) / k, y: (e.clientY - stage.top) / k };
  };

  const startDrag = (from: DragFrom, id: string, e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (match.phase !== "shop" || scout) return;
    const p = stagePoint(e);
    dragRef.current = { from, id, x: p.x, y: p.y, sx: p.x, sy: p.y, active: false };
  };

  const drop = (d: Drag, zone: string | undefined, i: number) => {
    if (zone === "sell") {
      if (d.from.zone === "board" || d.from.zone === "bench") send({ t: "sell", from: d.from });
      return;
    }
    if (zone !== "board" && zone !== "bench") return;
    const to: Place = { zone, i };
    if (d.from.zone === "shop") send({ t: "buy", slot: d.from.i, to });
    else if (d.from.zone === "item") send({ t: "equip", item: d.from.i, to });
    else if (!samePlace(d.from, to)) send({ t: "move", from: d.from, to });
    sfx.play("click");
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const p = stagePoint(e);
      d.x = p.x;
      d.y = p.y;
      if (!d.active && Math.hypot(p.x - d.sx, p.y - d.sy) > 8) d.active = true;
      if (d.active) setDrag({ ...d });
    };
    const up = (e: PointerEvent) => {
      const d = dragRef.current;
      dragRef.current = null;
      if (!d || !d.active) return;
      setDrag(null);
      swallowClick.current = true;
      window.setTimeout(() => {
        swallowClick.current = false;
      }, 0);
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-zone]");
      if (el) drop(d, el.dataset.zone, Number(el.dataset.i ?? 0));
    };
    const cancel = () => {
      dragRef.current = null;
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
    // Bound once; reads the latest match through refs and the send closure is stable enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- taps

  const pieceAt = (place: Place): Piece | null => (me ? (place.zone === "board" ? me.board : me.bench)[place.i] ?? null : null);

  const onSeat = (place: Place) => {
    if (swallowClick.current || !me || scout) return;
    const piece = pieceAt(place);
    if (selected) {
      if (selected.zone === "item") send({ t: "equip", item: selected.i, to: place });
      else if (selected.zone === "shop") send({ t: "buy", slot: selected.i, to: place });
      else if (!samePlace(selected, place)) send({ t: "move", from: selected, to: place });
      setSelected(null);
      return;
    }
    if (piece) {
      setSelected(place);
      setFocus({ kind: "unit", piece });
      sfx.play("click");
    }
  };

  const onCard = (i: number) => {
    if (swallowClick.current || !me) return;
    const id = me.shop[i];
    if (!id) return;
    const def = unitDef(id);
    if (selected?.zone === "shop" && selected.i === i) {
      send({ t: "buy", slot: i });
      setSelected(null);
      sfx.play("buy");
      if (def && me.gold >= def.cost) flashBuy(i);
      return;
    }
    // A mouse buys on the first click; a touch reads the card first.
    if (lastPointer.current === "mouse") {
      send({ t: "buy", slot: i });
      sfx.play("buy");
      if (def && me.gold >= def.cost) flashBuy(i);
      return;
    }
    setSelected({ zone: "shop", i });
    setFocus({ kind: "card", id });
  };

  const onItem = (i: number) => {
    if (swallowClick.current || !me) return;
    const id = me.items[i];
    if (!id) return;
    setSelected(selected?.zone === "item" && selected.i === i ? null : { zone: "item", i });
    setFocus({ kind: "item", id });
  };

  const lastPointer = useRef("mouse");

  const sellSelected = () => {
    if (selected && (selected.zone === "board" || selected.zone === "bench")) {
      send({ t: "sell", from: selected });
      setSelected(null);
      setFocus(null);
      sfx.play("reroll");
    }
  };

  // ---------------------------------------------------------------- derived

  const team = useMemo(() => (me ? traits(me.board) : []), [me]);
  const left = Math.max(0, Math.ceil((match.endsAt - now) / 1000));
  const phaseTotal = match.phase === "shop" ? (match.round === 1 ? 20 : 30) : 30;
  const pve = PVE_ROUNDS.includes(match.round);
  const mine = match.phase === "battle" ? myFight(match, client.me) : null;
  const foeName = mine ? (mine.fight.b === "pve" ? t("pve") : player(match, mine.side === 0 ? mine.fight.b : mine.fight.a)?.name ?? "") : "";
  const ranking = [...match.players].sort((a, b) => (a.place || 0) - (b.place || 0) || b.hp - a.hp);
  const dragPlace = drag && (drag.from.zone === "board" || drag.from.zone === "bench") ? drag.from : null;
  const carrying = Boolean(drag) || Boolean(selected);
  // The synergy being looked at: its units light up on the board, the bench and in the shop.
  const lookTrait = focus?.kind === "trait" ? focus.trait : null;
  const hasTrait = (id: string | null | undefined) => {
    if (!lookTrait || !id) return false;
    const d = unitDef(id);
    return Boolean(d && (d.origin === lookTrait || d.cls === lookTrait));
  };
  const owned = new Set(team.map((s) => s.trait));
  // What buying a shop card would do with the copies already owned (board and bench): three of a kind
  // at one star merge into the next, so a card that completes a set shows the star it would make.
  const copies = new Map<string, number[]>();
  if (me) {
    for (const q of [...me.board, ...me.bench]) {
      if (!q) continue;
      const c = copies.get(q.id) ?? [0, 0, 0, 0];
      c[q.star]++;
      copies.set(q.id, c);
    }
  }
  const upgradeOf = (id: string): { have: number; star: number } => {
    const c = copies.get(id);
    if (!c) return { have: 0, star: 0 };
    const have = c[1] + c[2] * 3 + c[3] * 9;
    if (c[1] < 2) return { have, star: 0 };
    return { have, star: c[2] >= 2 ? 3 : 2 };
  };
  const seatClass = (place: Place, extra = "") =>
    `seat${extra}${samePlace(selected, place) || samePlace(dragPlace, place) ? " picked" : carrying ? " target" : ""}${hasTrait(pieceAt(place)?.id) ? " syn" : ""}`;
  const down = (place: Place) => (e: React.PointerEvent) => {
    lastPointer.current = e.pointerType;
    const piece = pieceAt(place);
    if (piece) startDrag(place, piece.id, e);
  };
  const shopPhase = match.phase === "shop";
  const interest = me ? Math.min(5, Math.floor(me.gold / 10)) : 0;
  const out = !me || me.place > 0;

  return (
    <div className="game" ref={rootRef}>
      <header className="topbar" data-tut="top">
        <div className="round-block">
          <span className="round">{t("round")} <b>{match.round}</b></span>
          <span className={`phase-chip ${shopPhase ? "prep" : pve ? "raid" : "fight"}`}>
            <Icon name={shopPhase ? "hourglass" : pve ? "skull" : "sword"} size={12} />
            {shopPhase ? t("phaseShop") : pve ? t("pve") : t("phaseBattle")}
          </span>
          {shopPhase && pve && <span className="phase-chip raid next"><Icon name="skull" size={12} />{t("pve")}</span>}
        </div>
        <div className={`timer${shopPhase && left <= 5 ? " urgent" : ""}${shopPhase ? "" : " battle"}`} data-tut="timer">
          <i style={{ width: `${Math.min(100, (left / phaseTotal) * 100)}%` }} className={left <= 5 ? "low" : ""} />
          <span>{left}<small>s</small></span>
        </div>
        {me && (
          <>
            <div className={`hud-chip hp-chip${me.hp <= 30 ? " low" : ""}${Date.now() - hurt < 600 ? " shake" : ""}`} title={t("hp")}>
              <Icon name="heart" size={16} />
              <b>{me.hp}</b>
              {floats.filter((f) => f.kind === "hp").map((f) => <span key={f.id} className="float down">{f.text}</span>)}
            </div>
            <div className="hud-chip purse" title={`${t("interest")} +${interest}`}>
              <Icon name="coin" size={16} />
              <b>{me.gold}</b>
              <span className="interest" aria-label={`${t("interest")} +${interest}`}>
                {[1, 2, 3, 4, 5].map((n) => <i key={n} className={interest >= n ? "on" : ""} />)}
              </span>
              {floats.filter((f) => f.kind === "gold").map((f) => <span key={f.id} className={`float ${f.up ? "up" : "down"}`}>{f.text}</span>)}
            </div>
            <div className="hud-chip lv" data-tut="level">
              <span className="lv-num">Lv<b>{me.level}</b></span>
              {me.level < MAX_LEVEL ? (
                <span className="xp">
                  <i style={{ width: `${(me.xp / xpToNext(me.level)) * 100}%` }} />
                  <em>{me.xp}/{xpToNext(me.level)}</em>
                </span>
              ) : (
                <span className="xp max"><em>MAX</em></span>
              )}
            </div>
          </>
        )}
        {shopPhase && me && !out && (
          <button className={`btn small${me.ready ? " on" : ""}`} data-tut="ready" onClick={() => send({ t: "ready" })} disabled={me.ready}>
            {me.ready ? t("waiting") : t("ready")}
          </button>
        )}
        <button className="btn tiny" onClick={() => setConfirmQuit(true)}>{t("quit")}</button>
      </header>

      <aside className="players" data-tut="players">
        {ranking.map((p, rank) => {
          const fallen = p.place > 0;
          const isMe = p.id === client.me;
          const hp = Math.max(0, p.hp);
          return (
            <button key={p.id} className={`pl${isMe ? " me" : ""}${scout === p.id ? " on" : ""}${fallen ? " out" : ""}${hitIds.includes(p.id) ? " hit" : ""}`} disabled={match.phase !== "shop" || fallen} onClick={() => setScout(isMe || scout === p.id ? null : p.id)}>
              <span className="pl-rank">{fallen ? `#${p.place}` : rank + 1}</span>
              <span className="pl-top">
                <FitName className="pl-name" text={p.name} width={isMe ? 74 : 92} max={13} min={11} />
                {isMe && <em className="pl-me">{t("you")}</em>}
                <span className="pl-lv">Lv{p.level}</span>
              </span>
              <span className="pl-bottom">
                <span className={`pl-hp${hp <= 30 ? " low" : ""}`}><i style={{ width: `${hp}%` }} /></span>
                <span className="pl-num">{fallen ? t("eliminated") : hp}</span>
              </span>
              {!fallen && p.streak >= 2 && <em className="streak w">{p.streak}{t("winStreak")}</em>}
              {!fallen && p.streak <= -2 && <em className="streak l">{-p.streak}{t("loseStreak")}</em>}
            </button>
          );
        })}
        {shopPhase && <div className="pl-hint">{scout ? t("scout") : ""}</div>}
      </aside>

      {shopPhase && (
        <aside className="traits" data-tut="traits">
          <div className="label">{t("traits")}</div>
          {team.slice(0, 8).map((s) => {
            const steps = TRAIT_STEPS[s.trait];
            const next = steps.find((n) => n > s.count);
            return (
              <button
                key={s.trait}
                className={`trait lv${Math.min(3, s.level)}${focus?.kind === "trait" && focus.trait === s.trait ? " on" : ""}${popTrait === s.trait ? " pop" : ""}`}
                onMouseEnter={() => setFocus({ kind: "trait", trait: s.trait })}
                onClick={() => setFocus(focus?.kind === "trait" && focus.trait === s.trait ? null : { kind: "trait", trait: s.trait })}
              >
                <span className="trait-badge"><Emblem trait={s.trait} size={20} /></span>
                <span className="trait-text">
                  <span className="trait-name">{traitName(s.trait)}</span>
                  <span className="steps">
                    {steps.map((n) => <i key={n} className={s.count >= n ? "on" : ""}>{n}</i>)}
                  </span>
                </span>
                <b>{next ? <>{s.count}<small>/{next}</small></> : s.count}</b>
              </button>
            );
          })}
          {team.length === 0 && <div className="hint">{t("traits")}: 2·4·6</div>}
        </aside>
      )}

      {match.phase === "battle" && !view.finished && team.some((s) => s.level > 0) && (
        <aside className="traits battle-traits">
          {team.filter((s) => s.level > 0).slice(0, 6).map((s) => (
            <div key={s.trait} className={`trait lv${Math.min(3, s.level)}`}>
              <span className="trait-badge"><Emblem trait={s.trait} size={16} /></span>
              <span className="trait-name">{traitName(s.trait)}</span>
              <b>{s.count}</b>
            </div>
          ))}
        </aside>
      )}

      {shopPhase && scout && (() => {
        const them = player(match, scout);
        if (!them) return null;
        return (
          <div className="scout-bar">
            <div className="scout-head">
              {t("scout")}: <b>{them.name}</b>
              <span>Lv{them.level} · <Price n={them.gold} />{them.streak >= 2 ? ` · ${them.streak}${t("winStreak")}` : them.streak <= -2 ? ` · ${-them.streak}${t("loseStreak")}` : ""}</span>
              <button className="btn tiny" onClick={() => setScout(null)}>{t("backToMine")}</button>
            </div>
            <div className="scout-bench">
              {them.bench.map((q, i) => (
                <span key={i} className="scout-slot">{q && <Portrait id={q.id} width={44} height={38} scale={1} />}{q && q.star > 1 && <i className={`stars s${q.star}`}>{"★".repeat(q.star)}</i>}</span>
              ))}
            </div>
          </div>
        );
      })()}

      {shopPhase && me && !scout && !out && (
        <div className="wall" data-tut="board">
          {Array.from({ length: BOARD_SLOTS }, (_, i) => {
            const { x, y } = shopSeat(i);
            const place: Place = { zone: "board", i };
            return <button key={i} aria-label={`board ${i + 1}`} className={seatClass(place)} data-zone="board" data-i={i} style={{ left: x * 2 - SEAT_W, top: y * 2 - SEAT_H * 2 + 12, width: SEAT_W * 2, height: SEAT_H * 2 }} onPointerDown={down(place)} onClick={() => onSeat(place)} onMouseEnter={() => { const q = pieceAt(place); if (q) setFocus({ kind: "unit", piece: q }); }} />;
          })}
          <div className="cap">{t("units")} {boardCount(me.board)}/{boardCap(me)}</div>
        </div>
      )}

      {shopPhase && focus && !scout && (
        <div className="focus">
          {focus.kind === "unit" && <UnitInfo id={focus.piece.id} star={focus.piece.star} items={focus.piece.items ?? []} />}
          {focus.kind === "card" && <UnitInfo id={focus.id} star={1} items={[]} />}
          {focus.kind === "item" && <ItemInfo id={focus.id} />}
          {focus.kind === "trait" && me && <TraitInfo trait={focus.trait} board={me.board} />}
        </div>
      )}

      {shopPhase && me && !out && (
        <section className={`bottom${dragPlace ? " sell-zone" : ""}`}>
          <div className="items" data-tut="items">
            <div className="label">{t("items")}</div>
            <div className="item-grid">
              {Array.from({ length: 10 }, (_, i) => {
                const id = me.items[i];
                return (
                  <button
                    key={i}
                    className={`item${id ? (isComponent(id) ? "" : " done") : " empty"}${selected?.zone === "item" && selected.i === i ? " picked" : ""}`}
                    disabled={!id}
                    title={id ? itemName(id) : ""}
                    style={id ? itemIcon(id) : undefined}
                    onPointerDown={(e) => { lastPointer.current = e.pointerType; if (id) startDrag({ zone: "item", i }, id, e); }}
                    onClick={() => onItem(i)}
                    onMouseEnter={() => { if (id) setFocus({ kind: "item", id }); }}
                  />
                );
              })}
            </div>
          </div>

          <div className="bench" data-tut="bench">
            <span className="row-tag bench-tag">{t("bench")} <b>{me.bench.filter(Boolean).length}/{BENCH_SLOTS}</b></span>
            {me.bench.slice(0, BENCH_SLOTS).map((piece, i) => {
              const place: Place = { zone: "bench", i };
              return (
                <button key={i} aria-label={`bench ${i + 1}`} className={seatClass(place, " bench-seat")} data-zone="bench" data-i={i} onPointerDown={down(place)} onClick={() => onSeat(place)} onMouseEnter={() => { if (piece) setFocus({ kind: "unit", piece }); }}>
                  {piece && <Portrait id={piece.id} width={70} height={58} scale={1} />}
                  {piece && piece.star > 1 && <span className={`stars s${piece.star}`}>{"★".repeat(piece.star)}</span>}
                  {piece && (piece.items?.length ?? 0) > 0 && (
                    <span className="pips">{piece.items?.map((it, k) => <i key={k} style={itemIcon(it)} />)}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="shop-row" data-tut="shop" data-zone={dragPlace ? "sell" : undefined}>
            <span className="row-tag shop-tag"><Icon name="coin" size={10} />{t("shopWord")}</span>
            {dragPlace && <div className="sell-hint">{t("dropToSell")}</div>}
            {me.shop.map((id, i) => {
              const def = id ? unitDef(id) : undefined;
              return (
                <button
                  key={i}
                  className={`card c${def?.cost ?? 0}${selected?.zone === "shop" && selected.i === i ? " picked" : ""}${def && def.cost > me.gold ? " poor" : ""}${boughtSlot === i ? " bought" : ""}${hasTrait(id) ? " syn" : ""}${id && upgradeOf(id).star > 0 ? " upgrade" : id && upgradeOf(id).have > 0 ? " owned" : ""}`}
                  disabled={!def}
                  onPointerDown={(e) => { lastPointer.current = e.pointerType; if (id) startDrag({ zone: "shop", i }, id, e); }}
                  onMouseEnter={() => { if (id) setFocus({ kind: "card", id }); }}
                  onClick={() => onCard(i)}
                >
                  {def && id && (
                    <>
                      <span className="card-art"><Portrait id={id} width={60} height={48} scale={1} /></span>
                      {upgradeOf(id).star > 0 ? (
                        <span className={`card-up s${upgradeOf(id).star}`}>{"★".repeat(upgradeOf(id).star)}</span>
                      ) : upgradeOf(id).have > 0 ? (
                        <span className="card-own">{t("ownedWord")}</span>
                      ) : null}
                      <span className="price"><Icon name="coin" size={10} />{def.cost}</span>
                      <span className="card-traits"><span className={owned.has(def.origin) ? "own" : ""}>{traitName(def.origin)}</span><br /><span className={owned.has(def.cls) ? "own" : ""}>{traitName(def.cls)}</span></span>
                      <FitName className="card-name" text={unitName(id)} width={104} max={13} min={11} />
                    </>
                  )}
                </button>
              );
            })}
          </div>

          <div className="shop-buttons">
            <button className="btn small" onClick={() => send({ t: "xp" })} disabled={me.gold < XP_COST || me.level >= MAX_LEVEL} data-tut="xp">
              <Icon name="xp" size={14} />{t("buyXp")}<Price n={XP_COST} />
            </button>
            <button className="btn small" onClick={() => { send({ t: "reroll" }); sfx.play("reroll"); }} disabled={me.gold < REROLL_COST}>
              <Icon name="reroll" size={14} />{t("reroll")}<Price n={REROLL_COST} />
            </button>
            <button className={`btn small${me.locked ? " on" : ""}`} onClick={() => send({ t: "lock" })}>
              <Icon name="lock" size={14} />{me.locked ? t("locked") : t("lock")}
            </button>
            {selected && (selected.zone === "board" || selected.zone === "bench") && pieceAt(selected) && (
              <button className="btn small danger" onClick={sellSelected}>
                {t("sell")}<Price n={sellValue((unitDef(pieceAt(selected)!.id)?.cost ?? 1) as Cost, pieceAt(selected)!.star)} plus />
              </button>
            )}
          </div>
        </section>
      )}

      {match.phase === "battle" && mine && (
        <>
          <div className="versus">
            <span className="me">{player(match, mine.side === 0 ? mine.fight.a : mine.fight.b)?.name}</span>
            <em>{t("vs")}</em>
            <span className="them">{foeName}{mine.fight.ghost && mine.side === 0 ? " (copy)" : ""}</span>
          </div>
          <div className="battle-tools">
            <button className="btn tiny" onClick={() => { const next = speed === 1 ? 2 : 1; view.speed = next; setSpeed(next); }}>{speed}x</button>
          </div>
          {view.finished && (
            <div className={`verdict ${mine.fight.winner === mine.side ? "won" : "lost"}`}>
              {mine.fight.winner === mine.side ? t("victory") : t("defeat")}
              {mine.fight.winner !== mine.side && mine.fight.damage > 0 && <small>-{mine.fight.damage} ♥</small>}
            </div>
          )}
          {view.finished && mine.fight.drops.length > 0 && mine.side === 0 && (
            <div className="loot">
              <div className="loot-title">{t("lootWord")}</div>
              <div className="loot-row">
                {mine.fight.drops.map((d, k) => (
                  <div key={k} className={`loot-item${isComponent(d) ? "" : " done"}`} style={{ animationDelay: `${0.15 + k * 0.22}s` }}>
                    <span className="loot-slot"><i style={itemIcon(d)} /></span>
                    <span className="loot-name">{itemName(d)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {view.finished && <DamageBoard view={view} />}
        </>
      )}

      {banner && (
        <div className="banner" key={banner.id}>
          <b>{banner.text}</b>
          {banner.sub && <span>{banner.sub}</span>}
        </div>
      )}

      {out && match.phase !== "over" && <div className="out-banner">{t("eliminated")} #{me?.place}</div>}

      {shopPhase && me && me.offer.length > 0 && (
        <div className="modal draft">
          <div className="panel wide">
            <h2>{t("pickTitle")}</h2>
            <p className="sub">{t("pickHint")}</p>
            <div className="draft-row">
              {me.offer.map((id, i) => {
                const def = unitDef(id);
                if (!def) return null;
                return (
                  <button key={i} className={`draft-card c${def.cost}${chosen === i ? " chosen" : chosen !== null ? " faded" : ""}`} onClick={() => pickDraft(i)} disabled={chosen !== null}>
                    <span className="draft-art"><Portrait id={id} width={168} height={124} scale={2} /></span>
                    <span className="draft-cost"><Price n={def.cost} /></span>
                    <b className="draft-name">{unitName(id)}</b>
                    <span className="draft-traits"><span>{traitName(def.origin)}</span><span>{traitName(def.cls)}</span></span>
                    <span className="draft-skill"><em>{t("skillWord")}</em>{skillText(def.skill)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {drag && (
        <div className="drag-ghost" style={{ left: drag.x - 40, top: drag.y - 48 }}>
          {drag.from.zone === "item" ? <i className="item-ghost" style={itemIcon(drag.id)} /> : <Portrait id={drag.id} width={80} height={80} scale={1.5} />}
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

export function aliveCount(m: MatchState): number {
  return alive(m).length;
}

// After a fight: my side's units by damage dealt, the top one as MVP.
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
