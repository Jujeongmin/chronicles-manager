import { useEffect, useState } from "react";
import { LOSSES_TO_FINISH, UNIT_COST, WINS_TO_FINISH } from "../game/rules/run";
import type { LadderRow } from "../game/rules/service";
import { FAMILIES } from "../game/rules/units";
import type { GameApi } from "../net/api";

export function LadderPanel({ api, onClose }: { api: GameApi; onClose(): void }) {
  const [rows, setRows] = useState<LadderRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api.ladder().then(
      (r) => {
        if (live) setRows(r);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [api]);

  return (
    <div className="modal">
      <div className="panel wide">
        <h2>시즌 랭킹</h2>
        {api.offline && <p className="sub">오프라인 연습 기록입니다.</p>}
        <div className="ladder">
          {failed && <p>불러오지 못했습니다.</p>}
          {rows === null && !failed && <p>불러오는 중…</p>}
          {rows?.length === 0 && <p>아직 기록이 없습니다. 첫 번째 전사가 되세요.</p>}
          {rows?.map((r, i) => (
            <div key={i} className={`ladder-row${r.mine ? " mine" : ""}`}>
              <span className="pos">{i + 1}</span>
              <span className="name">{r.name}</span>
              <span>최고 {r.best}승</span>
              <b>{r.rating}</b>
            </div>
          ))}
        </div>
        <div className="row"><button className="btn" onClick={onClose}>닫기</button></div>
      </div>
    </div>
  );
}

export function HelpPanel({ onClose }: { onClose(): void }) {
  return (
    <div className="modal">
      <div className="panel wide">
        <h2>게임 방법</h2>
        <ul className="help">
          <li>매 라운드 골드 10을 받아 유닛을 {UNIT_COST}골드에 고용합니다.</li>
          <li>같은 유닛 3개를 모으면 자동으로 합성되어 별이 오릅니다.</li>
          <li>전투는 자동입니다. 근접은 앞줄, 원거리는 뒷줄이 유리합니다.</li>
          <li>상대는 같은 라운드를 치른 다른 플레이어의 덱입니다.</li>
          <li>{WINS_TO_FINISH}승을 하거나 {LOSSES_TO_FINISH}패를 하면 원정이 끝나고 승수만큼 랭크 점수가 오르내립니다.</li>
        </ul>
        <div className="fam-grid">
          {Object.values(FAMILIES).map((f) => (
            <div key={f.name}><b>{f.name}</b> {f.two} / {f.four}</div>
          ))}
        </div>
        <div className="row"><button className="btn" onClick={onClose}>닫기</button></div>
      </div>
    </div>
  );
}
