import { WINS_TO_FINISH } from "../game/rules/run";
import type { RunEnd } from "../game/rules/service";

export function EndScreen({ end, onContinue, onLadder }: { end: RunEnd; onContinue(): void; onLadder(): void }) {
  const perfect = end.wins >= WINS_TO_FINISH;
  return (
    <div className="modal">
      <div className="panel">
        <h2>{perfect ? "발할라 입성" : "원정 종료"}</h2>
        <div className="big-number">{end.wins}승 {end.losses}패</div>
        <div className={`delta ${end.delta >= 0 ? "up" : "down"}`}>
          랭크 점수 {end.delta >= 0 ? "+" : ""}{end.delta}
        </div>
        <div className="sub">현재 {end.rating}점 · 최고 {end.best}승</div>
        <div className="row">
          <button className="btn" onClick={onLadder}>랭킹</button>
          <button className="btn gold" onClick={onContinue}>돌아가기</button>
        </div>
      </div>
    </div>
  );
}
