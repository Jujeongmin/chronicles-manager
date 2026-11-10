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

  const seatClass = (place: Place, extra = "") =>
    `seat${extra}${samePlace(selected, place) ? " picked" : selected ? " target" : ""}`;

  return (
    <div className="shop">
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
          return <button key={i} aria-label={`출전 칸 ${i + 1}`} className={seatClass(place)} style={{ left: x * 2 - 56, top: y * 2 - 100, width: 112, height: 108 }} onPointerDown={(e) => { lastPointer.current = e.pointerType; }} onClick={() => onSeat(place)} />;
        })}
        <div className="col-label" style={{ left: shopSeat(3).x * 2 - 56 }}>후열</div>
        <div className="col-label" style={{ left: shopSeat(0).x * 2 - 56 }}>전열</div>
      </div>

      <section className="market">
        {state.shop.map((id, i) => {
          const def = id ? unitDef(id) : undefined;
          return (
            <button
              key={i}
              className={`card tier${def?.tier ?? 0}${pickedCard === i ? " picked" : ""}`}
              disabled={!def}
              aria-label={def ? `${def.name} 고용 ${UNIT_COST}골드` : "빈 칸"}
              onPointerDown={(e) => { lastPointer.current = e.pointerType; }}
              onMouseEnter={() => { if (def) setDetail({ def, star: 1 }); }}
              onClick={() => onCard(i)}
            >
              {def && (
                <>
                  <Portrait id={def.id} width={86} height={92} scale={1.5} />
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
              <button key={i} aria-label={def ? `대기 ${def.name}` : `대기 칸 ${i + 1}`} className={seatClass(place, " bench-seat")} onPointerDown={(e) => { lastPointer.current = e.pointerType; }} onClick={() => onSeat(place)}>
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
