import { useEffect, useMemo, useRef, useState } from "react";
import { sfx } from "../game/audio/sfx";
import { BOARD_SLOTS, slotPosition, synergies, type Piece, type Team } from "../game/rules/battle";
import {
  BENCH_SLOTS, LOSSES_TO_FINISH, REROLL_COST, RuleError, SELL_VALUE, UNIT_COST, WINS_TO_FINISH,
  applyAction, boardCap, boardCount, type Action, type Place, type RunState,
} from "../game/rules/run";
import type { FightReport } from "../game/rules/service";
import { FAMILIES, MELEE_REACH, STAR_POWER, skillText, unitDef, type UnitDef } from "../game/rules/units";
import { BENCH_X, BENCH_Y } from "../game/view/FieldView";
import type { GameApi } from "../net/api";
import { Portrait } from "./Portrait";

interface Props {
  api: GameApi;
  run: RunState;
  onFight(report: FightReport): void;
  onError(message: string): void;
  onBoard(board: Team, bench: RunState["bench"]): void;
  onAbandon(): void;
}

const TIER_NAMES = ["", "일반", "희귀", "전설"];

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

  useEffect(() => {
    onBoard(state.board, state.bench);
    // The view keeps drawing what it was last given.
  }, [state.board, state.bench, onBoard]);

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

  const buy = (slot: number) => {
    const id = state.shop[slot];
    if (!id) return;
    const def = unitDef(id);
    const stars = (s: RunState) => [...s.board, ...s.bench].reduce((n, p) => n + (p?.star ?? 0), 0);
    let next = apply({ t: "buy", slot }, state);
    if (!next) return;
    sfx.play(stars(next) === stars(state) + 1 ? "buy" : "merge");
    const placed = next.bench.findIndex((p, i) => p?.id === id && p.star === 1 && !state.bench[i]);
    if (placed >= 0 && def) {
      const seat = seatFor(next, def);
      if (seat !== null) next = apply({ t: "move", from: { zone: "bench", i: placed }, to: { zone: "board", i: seat } }, next) ?? next;
    }
    setPickedCard(null);
    setSelected(null);
    setState(next);
  };

  const onCard = (slot: number) => {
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

  return (
    <div className="shop">
      <header className="topbar">
        <div className="round">라운드 {state.round}</div>
        <div className="pips" title="승리">
          {Array.from({ length: WINS_TO_FINISH }, (_, i) => <i key={i} className={i < state.wins ? "win on" : "win"} />)}
        </div>
        <div className="pips" title="남은 목숨">
          {Array.from({ length: LOSSES_TO_FINISH }, (_, i) => <i key={i} className={i < LOSSES_TO_FINISH - state.losses ? "life on" : "life"} />)}
        </div>
        <div className="purse">골드 <b>{state.gold}</b></div>
        <button className="btn tiny" onClick={() => setConfirmQuit(true)}>포기</button>
      </header>

      <div className="synergy">
        <div className="count">출전 {count}/{cap}</div>
        {team.length === 0 && <div className="syn-empty">같은 종족 2·4마리로 시너지</div>}
        {team.map((s) => (
          <div key={s.family} className={`syn lv${s.level}`} title={`2: ${FAMILIES[s.family].two} / 4: ${FAMILIES[s.family].four}`}>
            <span>{FAMILIES[s.family].name}</span> <b>{s.count}</b>
            {s.level > 0 && <em>{s.level === 2 ? FAMILIES[s.family].four : FAMILIES[s.family].two}</em>}
          </div>
        ))}
      </div>

      <div className="wall">
        {Array.from({ length: BOARD_SLOTS }, (_, i) => {
          const { x, y } = slotPosition(0, i);
          const place: Place = { zone: "board", i };
          return <button key={i} aria-label={`출전 칸 ${i + 1}`} className={`seat${samePlace(selected, place) ? " picked" : ""}`} style={{ left: x * 2 - 52, top: y * 2 - 112, width: 104, height: 122 }} onPointerDown={(e) => { lastPointer.current = e.pointerType; }} onClick={() => onSeat(place)} />;
        })}
        {Array.from({ length: BENCH_SLOTS }, (_, i) => {
          const place: Place = { zone: "bench", i };
          return <button key={i} aria-label={`대기 칸 ${i + 1}`} className={`seat bench${samePlace(selected, place) ? " picked" : ""}`} style={{ left: BENCH_X[i] * 2 - 54, top: BENCH_Y * 2 - 112, width: 108, height: 122 }} onClick={() => onSeat(place)} />;
        })}
      </div>

      <section className="market">
        {state.shop.map((id, i) => {
          const def = id ? unitDef(id) : undefined;
          return (
            <button
              key={i}
              className={`card tier${def?.tier ?? 0}${pickedCard === i ? " picked" : ""}`}
              disabled={!def}
              onPointerDown={(e) => { lastPointer.current = e.pointerType; }}
              onMouseEnter={() => { if (def) setDetail({ def, star: 1 }); }}
              onClick={() => onCard(i)}
            >
              {def && (
                <>
                  <Portrait id={def.id} width={82} height={72} scale={def.tier === 3 ? 1.2 : 1.5} />
                  <div className="card-name">{def.name}</div>
                  <div className="card-fam">{FAMILIES[def.family].name} · {TIER_NAMES[def.tier]}</div>
                </>
              )}
            </button>
          );
        })}
      </section>

      <section className="actions">
        <button className="btn" onClick={reroll} disabled={state.gold < REROLL_COST}>새로고침 {REROLL_COST}G</button>
        <span className="cost">유닛 {UNIT_COST}G</span>
        {selected && <button className="btn" onClick={sell}>판매 +{SELL_VALUE}G</button>}
        <button className="btn gold fight" onClick={() => void fight()} disabled={sending}>{sending ? "매칭 중…" : "출전!"}</button>
      </section>

      <section className="detail">
        {detail ? (
          <>
            <div className="d-head"><b>{detail.def.name}</b> {detail.star > 1 && <span className="star">{"★".repeat(detail.star)}</span>} <span>{FAMILIES[detail.def.family].name}</span></div>
            <div className="d-stats">
              체력 {Math.floor(detail.def.hp * STAR_POWER[detail.star])} · 공격 {Math.floor(detail.def.atk * STAR_POWER[detail.star])} · 마나 {detail.def.mana} · {detail.def.range > MELEE_REACH ? "원거리" : "근접"}
            </div>
            <div className="d-skill">{skillText(detail.def.skill)}</div>
          </>
        ) : (
          <div className="d-hint">카드를 사면 자동 배치 · 유닛을 누르고 다른 칸을 눌러 이동 · 3개 모으면 합성</div>
        )}
      </section>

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
