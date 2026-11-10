import { useEffect, useMemo, useRef, useState } from "react";
import { sfx } from "../game/audio/sfx";
import { BOARD_SLOTS, synergies, type Piece, type Team } from "../game/rules/battle";
import {
  BENCH_SLOTS, LOSSES_TO_FINISH, REROLL_COST, RuleError, SELL_VALUE, UNIT_COST, WINS_TO_FINISH,
  applyAction, boardCap, boardCount, type Action, type Place, type RunState,
} from "../game/rules/run";
import type { FightReport } from "../game/rules/service";
import { FAMILIES, MELEE_REACH, STAR_POWER, skillText, unitDef, type UnitDef } from "../game/rules/units";
import { shopSeat } from "../game/view/FieldView";
import type { GameApi } from "../net/api";
import { FitName } from "./FitName";
import { Portrait } from "./Portrait";

interface Props {
  api: GameApi;
  run: RunState;
  onFight(report: FightReport): void;
  onError(message: string): void;
  onBoard(board: Team): void;
  onAbandon(): void;
}

const TIER_NAMES = ["", "일반", "희귀", "전설"];

type DragFrom = Place | { zone: "shop"; i: number };

interface Drag {
  from: DragFrom;
  id: string;
  star: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  active: boolean;
}

function samePlace(a: Place | null, b: Place): boolean {
  return Boolean(a && a.zone === b.zone && a.i === b.i);
}

function pieceAt(state: RunState, place: Place): Piece | null {
  return (place.zone === "board" ? state.board : state.bench)[place.i] ?? null;
}

// Where a newly bought unit should stand: melee in front, shooters behind, by the middle first.
function seatFor(state: RunState, def: UnitDef): number | null {
  if (boardCount(state.board) >= boardCap(state.round)) return null;
  const order = def.range > MELEE_REACH ? [4, 3, 5, 1, 0, 2] : [1, 0, 2, 4, 3, 5];
  const open = order.find((slot) => !state.board[slot]);
  return open === undefined ? null : open;
}

export function ShopScreen({ api, run, onFight, onError, onBoard, onAbandon }: Props) {
  const [state, setState] = useState(run);
  const [selected, setSelected] = useState<Place | null>(null);
  const [detail, setDetail] = useState<{ def: UnitDef; star: number } | null>(null);
  const [pickedCard, setPickedCard] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const actions = useRef<Action[]>([]);
  const lastPointer = useRef("mouse");
  const rootRef = useRef<HTMLDivElement>(null);
  // Drag and drop: the pointer is followed from window listeners; the drop target is found under the
  // pointer by its data-zone. A drag that moved swallows the click that ends it.
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const swallowClick = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    onBoard(state.board);
    // The view keeps drawing what it was last given.
  }, [state.board, onBoard]);

  const apply = (action: Action, current: RunState): RunState | null => {
    try {
      const next = applyAction(current, action);
      actions.current.push(action);
      return next;
    } catch (e) {
      if (e instanceof RuleError) onError(e.message);
      else throw e;
      return null;
    }
  };

  // Buys shop card `slot`. A new (unmerged) unit goes to `to` when given, else to a sensible board seat.
  const buy = (slot: number, to: Place | null = null) => {
    const current = stateRef.current;
    const id = current.shop[slot];
    if (!id) return;
    const def = unitDef(id);
    const stars = (s: RunState) => [...s.board, ...s.bench].reduce((n, p) => n + (p?.star ?? 0), 0);
    let next = apply({ t: "buy", slot }, current);
    if (!next) return;
    sfx.play(stars(next) === stars(current) + 1 ? "buy" : "merge");
    const placed = next.bench.findIndex((p, i) => p?.id === id && p.star === 1 && !current.bench[i]);
    if (placed >= 0 && def) {
      const from: Place = { zone: "bench", i: placed };
      let seat: Place | null = to;
      if (!seat) {
        const auto = seatFor(next, def);
        seat = auto === null ? null : { zone: "board", i: auto };
      }
      if (seat && !samePlace(from, seat)) next = apply({ t: "move", from, to: seat }, next) ?? next;
    }
    setPickedCard(null);
    setSelected(null);
    setState(next);
  };

  const stagePoint = (e: { clientX: number; clientY: number }) => {
    const stage = rootRef.current?.closest(".stage")?.getBoundingClientRect();
    if (!stage) return { x: 0, y: 0 };
    const k = stage.width / 960;
    return { x: (e.clientX - stage.left) / k, y: (e.clientY - stage.top) / k };
  };

  const startDrag = (from: DragFrom, id: string, star: number, e: React.PointerEvent) => {
    lastPointer.current = e.pointerType;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = stagePoint(e);
    dragRef.current = { from, id, star, x: p.x, y: p.y, sx: p.x, sy: p.y, active: false };
  };

  const drop = (d: Drag, zone: string | undefined, i: number) => {
    if (zone === "sell") {
      if (d.from.zone === "shop") return;
      const next = apply({ t: "sell", from: d.from }, stateRef.current);
      if (!next) return;
      sfx.play("reroll");
      setSelected(null);
      setDetail(null);
      setState(next);
      return;
    }
    if (zone !== "board" && zone !== "bench") return;
    const to: Place = { zone, i };
    if (d.from.zone === "shop") {
      buy(d.from.i, to);
      return;
    }
    if (samePlace(d.from, to)) return;
    const next = apply({ t: "move", from: d.from, to }, stateRef.current);
    if (next) {
      sfx.play("click");
      setSelected(null);
      setState(next);
    }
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
    // Bound once: the handlers read the latest state through stateRef.
  }, []);

  const onCard = (slot: number) => {
    if (swallowClick.current) return;
    const id = state.shop[slot];
    if (!id) return;
    const def = unitDef(id);
    if (lastPointer.current === "mouse" || pickedCard === slot) {
      buy(slot);
      return;
    }
    // On a touch screen the first tap reads the card, the second buys it.
    setPickedCard(slot);
    setSelected(null);
    if (def) setDetail({ def, star: 1 });
    sfx.play("click");
  };

  const onSeat = (place: Place) => {
    if (swallowClick.current) return;
    const piece = pieceAt(state, place);
    if (selected) {
      if (samePlace(selected, place)) {
        setSelected(null);
        return;
      }
      const next = apply({ t: "move", from: selected, to: place }, state);
      if (next) {
        sfx.play("click");
        setState(next);
      }
      setSelected(null);
      return;
    }
    if (piece) {
      setSelected(place);
      setPickedCard(null);
      const def = unitDef(piece.id);
      if (def) setDetail({ def, star: piece.star });
      sfx.play("click");
    }
  };

  const sell = () => {
    if (!selected) return;
    const next = apply({ t: "sell", from: selected }, state);
    if (!next) return;
    sfx.play("reroll");
    setSelected(null);
    setDetail(null);
    setState(next);
  };

  const reroll = () => {
    const next = apply({ t: "reroll" }, state);
    if (!next) return;
    sfx.play("reroll");
    setPickedCard(null);
    setState(next);
  };

  const fight = async () => {
    if (sending) return;
    if (boardCount(state.board) === 0) {
      onError("출전시킬 유닛을 배치하세요");
      return;
    }
    setSending(true);
    try {
      onFight(await api.commitRound(state.id, state.round, actions.current));
    } catch (e) {
      onError(String((e as Error)?.message ?? e));
      setSending(false);
    }
  };

  const team = useMemo(() => synergies(state.board), [state.board]);
  const cap = boardCap(state.round);
  const count = boardCount(state.board);

  const dragPlace = drag && drag.from.zone !== "shop" ? drag.from : null;
  const seatClass = (place: Place, extra = "") =>
    `seat${extra}${samePlace(selected, place) || samePlace(dragPlace, place) ? " picked" : selected || drag ? " target" : ""}`;
  const seatDown = (place: Place) => (e: React.PointerEvent) => {
    lastPointer.current = e.pointerType;
    const piece = pieceAt(state, place);
    if (piece) startDrag(place, piece.id, piece.star, e);
  };
  const sellZone = dragPlace !== null;

  return (
    <div className="shop" ref={rootRef}>
      <header className="topbar">
        <div className="round">라운드 {state.round}</div>
        <div className="tally">
          <span className="tally-label">승리</span>
          <div className="pips">
            {Array.from({ length: WINS_TO_FINISH }, (_, i) => <i key={i} className={i < state.wins ? "win on" : "win"} />)}
          </div>
          <span className="tally-num">{state.wins}/{WINS_TO_FINISH}</span>
        </div>
        <div className="tally">
          <span className="tally-label">목숨</span>
          <div className="pips">
            {Array.from({ length: LOSSES_TO_FINISH }, (_, i) => <i key={i} className={i < LOSSES_TO_FINISH - state.losses ? "life on" : "life"} />)}
          </div>
        </div>
        <div className="purse">골드 <b>{state.gold}</b></div>
        <button className="btn tiny" onClick={() => setConfirmQuit(true)}>포기</button>
      </header>

      <div className="synergy">
        <div className="count">출전 {count}/{cap}</div>
        {team.length === 0 && <div className="syn-empty">같은 종족 2·4마리면 시너지</div>}
        {team.map((s) => {
          const next = s.count < 2 ? 2 : s.count < 4 ? 4 : null;
          return (
            <div key={s.family} className={`syn lv${s.level}`} title={`2: ${FAMILIES[s.family].two} / 4: ${FAMILIES[s.family].four}`}>
              {FAMILIES[s.family].name} <b>{next ? `${s.count}/${next}` : s.count}</b>
            </div>
          );
        })}
      </div>

      <div className="wall">
        {Array.from({ length: BOARD_SLOTS }, (_, i) => {
          const { x, y } = shopSeat(i);
          const place: Place = { zone: "board", i };
          return <button key={i} aria-label={`출전 칸 ${i + 1}`} className={seatClass(place)} data-zone="board" data-i={i} style={{ left: x * 2 - 56, top: y * 2 - 100, width: 112, height: 108 }} onPointerDown={seatDown(place)} onClick={() => onSeat(place)} />;
        })}
        <div className="col-label" style={{ left: shopSeat(3).x * 2 - 56 }}>후열</div>
        <div className="col-label" style={{ left: shopSeat(0).x * 2 - 56 }}>전열</div>
      </div>

      <section className={`market${sellZone ? " sell-zone" : ""}`} data-zone={sellZone ? "sell" : undefined}>
        {sellZone && <div className="sell-hint">여기에 놓으면 판매 +{SELL_VALUE}G</div>}
        {state.shop.map((id, i) => {
          const def = id ? unitDef(id) : undefined;
          return (
            <button
              key={i}
              className={`card tier${def?.tier ?? 0}${pickedCard === i ? " picked" : ""}`}
              disabled={!def}
              aria-label={def ? `${def.name} 고용 ${UNIT_COST}골드` : "빈 칸"}
              onPointerDown={(e) => {
                if (id) startDrag({ zone: "shop", i }, id, 1, e);
                else lastPointer.current = e.pointerType;
              }}
              onMouseEnter={() => { if (def) setDetail({ def, star: 1 }); }}
              onClick={() => onCard(i)}
            >
              {def && (
                <>
                  <Portrait id={def.id} width={86} height={92} scale={1.5} />
                  <span className="price">{UNIT_COST}G</span>
                  <FitName className="card-name" text={def.name} width={78} max={13} />
                  <div className="card-fam">{FAMILIES[def.family].name}</div>
                </>
              )}
            </button>
          );
        })}
      </section>

      <section className="actions">
        <button className="btn" onClick={reroll} disabled={state.gold < REROLL_COST}>새로고침 {REROLL_COST}G</button>
        <span className="cost">고용 {UNIT_COST}G</span>
        {selected && <button className="btn" onClick={sell}>판매 +{SELL_VALUE}G</button>}
        <button className="btn gold fight" onClick={() => void fight()} disabled={sending}>{sending ? "매칭 중…" : "출전!"}</button>
      </section>

      <section className="bench">
        <div className="bench-label">대기석</div>
        <div className="bench-row">
          {state.bench.map((piece, i) => {
            const place: Place = { zone: "bench", i };
            const def = piece ? unitDef(piece.id) : undefined;
            return (
              <button key={i} aria-label={def ? `대기 ${def.name}` : `대기 칸 ${i + 1}`} className={seatClass(place, " bench-seat")} data-zone="bench" data-i={i} onPointerDown={seatDown(place)} onClick={() => onSeat(place)}>
                {piece && def && (
                  <>
                    <Portrait id={piece.id} width={100} height={72} scale={1.5} />
                    {piece.star > 1 && <span className={`stars s${piece.star}`}>{"★".repeat(piece.star)}</span>}
                    <FitName className="bench-name" text={def.name} width={98} max={13} />
                  </>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <section className="detail">
        {detail ? (
          <>
            <div className="d-head"><b>{detail.def.name}</b> {detail.star > 1 && <span className="star">{"★".repeat(detail.star)}</span>} <span>{FAMILIES[detail.def.family].name} · {TIER_NAMES[detail.def.tier]}</span></div>
            <div className="d-stats">
              체력 {Math.floor(detail.def.hp * STAR_POWER[detail.star])} · 공격 {Math.floor(detail.def.atk * STAR_POWER[detail.star])} · 마나 {detail.def.mana} · {detail.def.range > MELEE_REACH ? "원거리" : "근접"}
            </div>
            <div className="d-skill">{skillText(detail.def.skill)}</div>
          </>
        ) : (
          <div className="d-hint">카드를 누르면 고용 · 유닛을 누른 뒤 다른 칸을 누르면 이동 · 같은 유닛 3개면 합성</div>
        )}
      </section>

      {drag && (
        <div className="drag-ghost" style={{ left: drag.x - 50, top: drag.y - 64 }}>
          <Portrait id={drag.id} width={100} height={96} scale={2} />
        </div>
      )}

      {confirmQuit && (
        <div className="modal">
          <div className="panel small-panel">
            <h2>원정 포기</h2>
            <p>지금까지의 승수로 랭크 점수가 정산됩니다.</p>
            <div className="row">
              <button className="btn" onClick={() => setConfirmQuit(false)}>계속하기</button>
              <button className="btn danger" onClick={onAbandon}>포기</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
