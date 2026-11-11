import { useEffect, useLayoutEffect, useState } from "react";
import { getLang, t } from "../game/i18n";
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
  { phase: ["ban"], target: null, ko: "크로니클 매니저에 오신 걸 환영해요! 저는 교관 발키리예요. 이번 판은 연습이라 랭크 점수에 영향이 없어요. 제가 설명하는 동안은 시간이 멈춰 있으니 천천히 따라오세요.", en: "Welcome to Chronicles Manager! I'm Valkyrie, your instructor. This is practice, so your rank is safe. The clock stands still while I talk, so take your time." },
  { phase: ["ban"], target: "team-us", ko: "왼쪽이 우리 팀이에요. 위 칸이 당신, 아래 칸이 같은 팀 감독이에요(지금은 봇). 두 감독이 챔피언을 2명씩 골라서, 4명이 함께 싸워요.", en: "On the left is your team: you on top, your teammate below (a bot for now). Each coach picks two champions, and all four fight together." },
  { phase: ["ban"], target: "team-them", ko: "오른쪽이 상대 팀이에요. 저쪽도 감독 2명이 챔피언을 2명씩 골라요.", en: "On the right is the other team. Their two coaches pick two champions each too." },
  { phase: ["ban"], target: "score", ko: "위쪽 점수판이에요. 한 판은 여러 '세트'로 이뤄져요. 세트를 먼저 2번 이기는 팀이 승리해요.", en: "This is the score. A match is played in sets; the first team to win two sets wins." },
  { phase: ["ban"], target: "draft-call", ko: "먼저 '밴'부터 해요. 상대가 쓰면 곤란할 것 같은 챔피언 1명을 골라서, 이번 판에는 아무도 못 쓰게 막는 거예요.", en: "First comes the ban: pick one champion you'd rather not face, and nobody can use it this match." },
  { phase: ["ban"], target: "champs", ko: "카드 오른쪽 위에 '추천' 표시가 붙은 챔피언이 보이죠? 연습 전투에서 특히 강했던 챔피언이에요. 고민되면 추천을 고르면 돼요.", en: "See the 'Tip' badge on some cards? Those champions did especially well in test fights. When in doubt, follow the tips." },
  { phase: ["ban"], target: "draft-center", dock: true, until: (_m, me) => Boolean(me.ban), ko: "추천 카드 하나를 누르고, 오른쪽 아래 빨간 '밴하기'를 눌러 보세요.", en: "Your turn: tap a card with a Tip badge, then press the red Ban button below." },
  { phase: ["ban", "pick"], target: null, ko: "잘했어요! 다른 감독들도 밴을 마치면 '픽'이 시작돼요. 다음 버튼을 누르면 시간이 다시 흘러요.", en: "Well done! Once every coach has banned, the picks begin. Press Next and the clock runs again." },

  // ---- pick
  { phase: ["pick"], when: firstPick, target: "draft-call", ko: "당신의 차례예요! 이제 함께 싸울 챔피언을 골라요. 순서는 블루1 → 레드1 → 레드2 → 블루2로 두 바퀴 돌고, 한 번에 12초가 주어져요.", en: "Your turn! Now pick a champion to fight with. The order goes Blue 1, Red 1, Red 2, Blue 2, twice round, with 12 seconds a turn." },
  { phase: ["pick"], when: firstPick, target: "champs", ko: "카드 아래 색 띠는 '역할'이에요. 수호자·전사는 앞에서 버티고, 궁수·마법사·암살자는 피해를 넣고, 치유사는 아군을 회복해요. 위쪽 버튼으로 역할별로 볼 수도 있어요.", en: "The coloured strip under each card is its role: guardians and warriors hold the front, rangers, mages and assassins deal damage, mystics heal. The buttons above filter by role." },
  { phase: ["pick"], when: firstPick, target: "tips", ko: "아래 '추천' 줄은 지금 우리 팀에 필요한 걸 알려줘요. 앞줄이 없으면 탱커를, 피해가 부족하면 딜러를 추천해요. 이름을 누르면 바로 선택돼요.", en: "The Tip line below tells you what your team needs right now: a front line, damage, a healer. Tap a name to select it." },
  { phase: ["pick"], when: firstPick, target: "draft-center", dock: true, until: (_m, me) => me.champs.length >= 1, ko: "추천 챔피언을 누르고 오른쪽 아래 '선택하기'를 눌러 보세요.", en: "Tap a tipped champion and press Pick to choose your first champion." },
  { phase: ["pick"], when: secondPick, target: "team-us", ko: "두 번째 픽이에요! 팀원 챔피언과 종족이나 직업이 같으면 '팀 시너지'가 켜져서 더 강해져요. 우리 팀 시너지는 여기 아래에 보여요. 추천 줄은 부족한 역할을 먼저, 그다음 시너지를 알려줘요.", en: "Second pick! Share an origin or class with your teammate's champions and a team synergy switches on; yours show down here. The tips name a missing role first, then synergies." },
  { phase: ["pick"], when: secondPick, target: "draft-center", dock: true, until: (_m, me) => me.champs.length >= 2, ko: "추천 줄을 보고 우리 팀에 맞는 챔피언을 골라 '선택하기'를 눌러 보세요.", en: "Read the tips, choose a champion that fits your team, and press Pick." },

  // ---- set prep
  { phase: ["plan"], target: null, ko: "챔피언 선택 끝! 이제 '세트 준비' 시간이에요. 세트마다 싸우기 전에 작전과 보급품을 정해요.", en: "Champions chosen! Now it's set prep: before every set you choose orders and a supply item." },
  { phase: ["plan"], target: "tactic", ko: "작전은 가위바위보예요. 돌격은 집중에, 수비는 돌격에, 집중은 수비에 강해요. 버튼에 마우스를 올리면 아래에 효과가 나와요. 상대가 지난 세트에 쓴 작전을 보고 이기는 작전을 고르는 게 요령이에요.", en: "Orders work like rock-paper-scissors: Assault beats Hunt, Guard beats Assault, Hunt beats Guard. Hover a button to read it. The trick is to counter what they used last set." },
  { phase: ["plan"], target: "tactic", until: (_m, me) => me.tactic !== "none", ko: "균형 말고 다른 작전 하나를 골라 보세요.", en: "Choose an order other than Balanced." },
  { phase: ["plan"], target: "supply", until: (_m, me) => me.offer.length === 0, ko: "이번엔 보급품이에요. 아이템 하나를 누르고, 그다음 왼쪽의 챔피언 카드를 눌러 장착하세요.", en: "Now the supply: tap an item, then tap one of your champion cards on the left to equip it." },
  { phase: ["plan"], target: "plan-side", ko: "오른쪽에서 팀원과 상대 팀의 챔피언, 그리고 우리 팀에 켜진 시너지를 볼 수 있어요. 상대 아이템도 여기서 확인해요.", en: "On the right: your teammate's and the other team's champions, their items, and your team's synergies." },
  { phase: ["plan"], target: "ready", until: (_m, me) => me.ready, ko: "다 됐으면 위쪽 '준비 완료'를 눌러요. 모두 준비하거나 시간이 끝나면 전투가 시작돼요.", en: "All set? Press Ready at the top. The fight starts when everyone is ready or time runs out." },

  // ---- battle
  { phase: ["battle"], target: null, ko: "전투는 자동으로 진행돼요. 근접 챔피언은 앞줄, 원거리는 뒷줄에 서요. 양옆에 켜진 시너지가 보이고, 마우스를 올리면 효과가 나와요.", en: "Fights play out on their own: melee champions in front, ranged behind. Both teams' synergies show at the sides; hover one to read it." },
  { phase: ["battle"], target: null, ko: "세트가 끝나면 다시 세트 준비로 돌아가요. 먼저 2세트를 이기면 승리! 이제 혼자서도 할 수 있어요. 연습이 끝나면 타이틀 화면의 '원정'에 도전해 보세요. 원정은 단판 승부로 단계를 하나씩 돌파하는 모드예요. 행운을 빌어요, 감독님!", en: "After the set you're back at set prep. Win two sets to win the match. You've got this, coach. After practice, take on the Expedition from the title screen: one-set fights, stage after stage. Good luck!" },
];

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
      const k = stage.width / 960;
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
  let bx = 260;
  let by = 184;
  if (rect && step.dock) {
    bx = Math.max(12, rect.x + rect.w / 2 - box.w / 2);
    by = rect.y + 4;
  } else if (rect) {
    bx = Math.max(12, Math.min(960 - box.w - 12, rect.x + rect.w / 2 - box.w / 2));
    if (rect.y + rect.h + 10 + box.h < 540) by = rect.y + rect.h + 10;
    else if (rect.y - box.h - 10 > 0) by = rect.y - box.h - 10;
    else {
      by = Math.max(12, Math.min(540 - box.h - 12, rect.y + 20));
      bx = rect.x + rect.w + 10 + box.w < 960 ? rect.x + rect.w + 10 : Math.max(12, rect.x - box.w - 10);
    }
  }
  const ko = getLang() === "ko";
  const total = STEPS.length;

  return (
    <div className={`tut${action ? " acting" : ""}`}>
      {rect ? (
        <>
          <div className="tut-shade" style={{ left: 0, top: 0, width: 960, height: Math.max(0, rect.y) }} />
          <div className="tut-shade" style={{ left: 0, top: rect.y + rect.h, width: 960, height: Math.max(0, 540 - rect.y - rect.h) }} />
          <div className="tut-shade" style={{ left: 0, top: rect.y, width: Math.max(0, rect.x), height: rect.h }} />
          <div className="tut-shade" style={{ left: rect.x + rect.w, top: rect.y, width: Math.max(0, 960 - rect.x - rect.w), height: rect.h }} />
          <div className="tut-hole" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} />
        </>
      ) : (
        <div className="tut-shade" style={{ inset: 0 }} />
      )}
      {step.dock ? (
        <div className="tut-box docked" style={{ left: bx, top: by, width: box.w }}>
          <span className="tut-face"><Portrait id="valkyrie" width={34} height={34} scale={1} bust /></span>
          <p>{ko ? step.ko : step.en}</p>
          <button className="btn tiny" onClick={onDone}>{t("skip")}</button>
        </div>
      ) : (
      <div className="tut-box" style={{ left: bx, top: by, width: box.w }}>
        <div className="tut-guide">
          <span className="tut-face"><Portrait id="valkyrie" width={52} height={52} scale={1} bust /></span>
          <span className="tut-who">{ko ? "교관 발키리" : "Instructor Valkyrie"}</span>
          <span className="tut-count">{Math.min(index + 1, total)} / {total}</span>
        </div>
        <p>{ko ? step.ko : step.en}</p>
        <div className="tut-actions">
          <button className="btn small" onClick={onDone}>{t("skip")}</button>
          {action ? (
            <span className="tut-doit">{ko ? "직접 해보세요" : "Your move"}</span>
          ) : (
            <button className="btn gold small" onClick={next}>{index + 1 >= total ? t("done") : t("next")}</button>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
