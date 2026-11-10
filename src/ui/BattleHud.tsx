import { useEffect, useState } from "react";
import { sfx } from "../game/audio/sfx";
import type { FightReport } from "../game/rules/service";
import type { FieldView } from "../game/view/FieldView";

interface Props {
  report: FightReport;
  myName: string;
  view: FieldView;
  onDone(): void;
}

export function BattleHud({ report, myName, view, onDone }: Props) {
  const [speed, setSpeed] = useState(1);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    const onFinished = () => {
      setFinished(true);
      sfx.play(report.won ? "win" : "lose");
    };
    window.addEventListener("battle-finished", onFinished);
    return () => window.removeEventListener("battle-finished", onFinished);
  }, [report.won]);

  useEffect(() => {
    if (!finished) return;
    const timer = window.setTimeout(onDone, 1100);
    return () => window.clearTimeout(timer);
  }, [finished, onDone]);

  const toggle = () => {
    const next = speed === 1 ? 2 : 1;
    view.speed = next;
    setSpeed(next);
  };

  return (
    <div className="battle">
      <div className="versus">
        <span className="me">{myName}</span>
        <em>라운드 {report.round}</em>
        <span className="them">{report.theirName}</span>
      </div>
      <div className="battle-tools">
        <button className="btn tiny" onClick={toggle}>{speed}배속</button>
        <button className="btn tiny" onClick={() => view.finishNow()}>건너뛰기</button>
      </div>
      {finished && <div className={`verdict ${report.won ? "won" : "lost"}`}>{report.won ? "승리" : "패배"}</div>}
    </div>
  );
}
