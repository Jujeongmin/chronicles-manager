import { useEffect, useLayoutEffect, useState } from "react";
import { register, say, t, type Pair } from "../game/i18n";
import { picker, player, type MatchState, type Phase, type PlayerState } from "../game/rules/match";
import { Portrait } from "./Portrait";

// A guided first practice match. Each step belongs to a phase of the match and waits for it; a step
// either explains a part of the screen (Next) or asks the player to do something and moves on once it
// is done. While a step is on screen the practice clock stands still, so nobody is rushed.

interface Step {
  phase: Phase[];
  // Only shown when this holds (for example: it is my turn to pick).
  when?: (m: MatchState, me: PlayerState) => boolean;
  // An action step: done (and moved past) once this holds.
  until?: (m: MatchState, me: PlayerState) => boolean;
  target: string | null;
  // A slim one-line box over the top edge of the target (for tall targets that leave no room around).
  dock?: boolean;
  ko: string;
  en: string;
}

const myPickTurn = (m: MatchState, me: PlayerState) => picker(m)?.id === me.id;
// The pick order goes round twice (four turns a round): my turn in the first round, then in the second.
const firstPick = (m: MatchState, me: PlayerState) => myPickTurn(m, me) && m.pickTurn < 4;
const secondPick = (m: MatchState, me: PlayerState) => myPickTurn(m, me) && m.pickTurn >= 4;

const STEPS: Step[] = [
  // ---- ban
  { phase: ["ban"], target: null, ko: "환영해요, 감독님! 연습 판이라 부담 없어요. 제가 말하는 동안은 시간이 멈춰요.", en: "Welcome, coach! This is practice, so relax. The clock stops while I talk." },
  { phase: ["ban"], target: "team-us", ko: "왼쪽이 우리 팀(나 + 팀원), 오른쪽이 상대 팀이에요.", en: "Your team (you and a mate) is on the left, the enemy on the right." },
  { phase: ["ban"], target: "draft-center", dock: true, until: (_m, me) => Boolean(me.ban), ko: "먼저 '밴': 상대가 못 쓰게 1명을 막아요. '추천' 카드를 누르고 빨간 '밴하기'!", en: "First, the ban: block one champion from the enemy. Tap a Tip card, then the red Ban button." },

  // ---- pick
  { phase: ["pick"], when: firstPick, target: "draft-center", dock: true, until: (_m, me) => me.champs.length >= 1, ko: "이제 '픽'! 색 띠는 역할(수호자·전사는 앞에서 버팀). 추천 카드를 누르고 '선택하기'!", en: "Now pick! The strip is the role (guardians and warriors hold the front). Tap a Tip card and press Pick!" },
  { phase: ["pick"], when: secondPick, target: "draft-center", dock: true, until: (_m, me) => me.champs.length >= 2, ko: "두 번째 픽! 팀원과 종족·직업이 같으면 시너지가 켜져요.", en: "Second pick! Share an origin or class with your mate for a synergy." },

  // ---- set prep
  { phase: ["plan"], target: "tactic", until: (_m, me) => me.tactic !== "none", ko: "작전은 가위바위보: 돌격은 집중을, 집중은 수비를, 수비는 돌격을 이겨요. 하나 골라 보세요.", en: "Orders are rock-paper-scissors: Assault beats Hunt, Hunt beats Guard, Guard beats Assault. Choose one." },
  { phase: ["plan"], target: "equip", until: (_m, me) => me.offer.length === 0, ko: "아이템을 누르고, 내 챔피언 카드를 눌러 장착하세요.", en: "Tap an item, then one of your champions to equip it." },
  { phase: ["plan"], target: "ready", until: (_m, me) => me.ready, ko: "다 됐으면 '준비 완료'!", en: "All set? Press Ready!" },

  // ---- battle
  { phase: ["battle"], target: null, ko: "전투는 자동이에요. 2세트를 먼저 이기면 승리! 연습이 끝나면 타이틀에서 '원정'에 도전해 보세요.", en: "Battles play themselves. Win two sets to win! After practice, take on the Expedition from the title." },
];

// The lines by step number (the [ko, en] above), for the other languages.
register("tutorial", {
  ...Object.fromEntries(STEPS.map((s, i): [string, Pair] => [`step${i}`, [s.ko, s.en]])),
  who: ["교관 발키리", "Instructor Valkyrie"],
  doit: ["직접 해보세요", "Your move"],
});

// The stage's width in its own pixels: 960 at 16:9, more on a wider screen (App.tsx).
function stageWidth(): number {
  const el = document.querySelector(".stage");
  return el instanceof HTMLElement && el.offsetWidth > 0 ? el.offsetWidth : 960;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function Tutorial({ match, me, onPause, onDone }: { match: MatchState; me: string; onPause(paused: boolean): void; onDone(): void }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const step = STEPS[index];
  const p = player(match, me);
  const visible = Boolean(step && p && step.phase.includes(match.phase) && (!step.when || step.when(match, p)));

  // An action done: on to the next step. A step whose phase has passed is skipped.
  useEffect(() => {
    if (!step || !p) return;
    if (step.until && step.until(match, p)) {
      setIndex((i) => i + 1);
      return;
    }
    const order: Phase[] = ["ban", "pick", "plan", "battle"];
    const last = Math.max(...step.phase.map((ph) => order.indexOf(ph)));
    if (order.indexOf(match.phase) > last || match.phase === "over") setIndex((i) => i + 1);
  }, [match, step, p]);

  useEffect(() => {
    if (index >= STEPS.length) onDone();
  }, [index, onDone]);

  // The clock stands still while a step is on screen.
  useEffect(() => {
    onPause(visible);
  }, [visible, onPause]);

  useLayoutEffect(() => {
    const measure = () => {
      if (!step?.target || !visible) {
        setRect(null);
        return;
      }
      const el = document.querySelector(`[data-tut="${step.target}"]`);
      const stage = document.querySelector(".stage")?.getBoundingClientRect();
      if (!el || !stage) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      const k = stage.width / stageWidth();
      setRect({ x: (r.left - stage.left) / k - 6, y: (r.top - stage.top) / k - 6, w: r.width / k + 12, h: r.height / k + 12 });
    };
    measure();
    const timer = window.setInterval(measure, 300);
    return () => window.clearInterval(timer);
  }, [step?.target, visible]);

  if (!step || !visible) return null;
  const action = Boolean(step.until);
  const next = () => setIndex((i) => i + 1);

  // Text box below the hole when there is room, else above, else beside; centred with no hole.
  const box = { w: step.dock ? 560 : 440, h: 172 };
  const SW = stageWidth();
  let bx = Math.round((SW - box.w) / 2);
  let by = 184;
  if (rect && step.dock) {
    bx = Math.max(12, rect.x + rect.w / 2 - box.w / 2);
    by = rect.y + 4;
  } else if (rect) {
    bx = Math.max(12, Math.min(SW - box.w - 12, rect.x + rect.w / 2 - box.w / 2));
    if (rect.y + rect.h + 10 + box.h < 540) by = rect.y + rect.h + 10;
    else if (rect.y - box.h - 10 > 0) by = rect.y - box.h - 10;
    else if (rect.x + rect.w + 10 + box.w < SW || rect.x - box.w - 10 > 0) {
      // Beside a tall target, where there is room.
      by = Math.max(12, Math.min(540 - box.h - 12, rect.y + 20));
      bx = rect.x + rect.w + 10 + box.w < SW ? rect.x + rect.w + 10 : rect.x - box.w - 10;
    } else {
      // No room around it: over the bottom of the target, away from what sits at its top.
      by = Math.max(12, Math.min(540 - box.h - 12, rect.y + rect.h - box.h - 8));
    }
  }
  const total = STEPS.length;
  const line = say(`tutorial.step${STEPS.indexOf(step)}`);

  return (
    <div className={`tut${action ? " acting" : ""}`}>
      {rect ? (
        <>
          <div className="tut-shade" style={{ left: 0, top: 0, width: SW, height: Math.max(0, rect.y) }} />
          <div className="tut-shade" style={{ left: 0, top: rect.y + rect.h, width: SW, height: Math.max(0, 540 - rect.y - rect.h) }} />
          <div className="tut-shade" style={{ left: 0, top: rect.y, width: Math.max(0, rect.x), height: rect.h }} />
          <div className="tut-shade" style={{ left: rect.x + rect.w, top: rect.y, width: Math.max(0, SW - rect.x - rect.w), height: rect.h }} />
          <div className="tut-hole" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} />
        </>
      ) : (
        <div className="tut-shade" style={{ inset: 0 }} />
      )}
      {step.dock ? (
        <div className="tut-box docked" style={{ left: bx, top: by, width: box.w }}>
          <span className="tut-face"><Portrait id="valkyrie" width={34} height={34} scale={1} bust /></span>
          <p>{line}</p>
          <button className="btn tiny" onClick={onDone}>{t("skip")}</button>
        </div>
      ) : (
      <div className="tut-box" style={{ left: bx, top: by, width: box.w }}>
        <div className="tut-guide">
          <span className="tut-face"><Portrait id="valkyrie" width={52} height={52} scale={1} bust /></span>
          <span className="tut-who">{say("tutorial.who")}</span>
          <span className="tut-count">{Math.min(index + 1, total)} / {total}</span>
        </div>
        <p>{line}</p>
        <div className="tut-actions">
          <button className="btn small" onClick={onDone}>{t("skip")}</button>
          {action ? (
            <span className="tut-doit">{say("tutorial.doit")}</span>
          ) : (
            <button className="btn gold small" onClick={next}>{index + 1 >= total ? t("done") : t("next")}</button>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
