import { useEffect, useLayoutEffect, useState } from "react";
import { getLang, t } from "../game/i18n";

// A guided first draft: dims the screen except one part at a time and says what it is for.
// Targets are elements marked data-tut="…". The practice match is paused meanwhile.

interface Step {
  target: string | null;
  ko: string;
  en: string;
}

const STEPS: Step[] = [
  { target: null, ko: "크로니클 매니저에 오신 걸 환영합니다! 당신은 감독입니다. 감독 2명이 한 팀이 되어 각자 챔피언 2명을 고르고, 4대4 자동 전투로 3판 2선승을 겨룹니다.", en: "Welcome to Chronicle Manager! You are a coach. Two coaches make a team, each picks two champions, and the teams' four champions fight on their own, best of three." },
  { target: "score", ko: "세트 점수입니다. 먼저 2세트를 이긴 팀이 승리합니다. 이기면 랭크 점수가 오르고, 지면 내려갑니다.", en: "The set score. The first team to win two sets wins the match and gains rank points." },
  { target: "draft-call", ko: "지금은 밴 단계입니다. 감독마다 상대가 쓰지 못하게 챔피언 1명을 금지합니다. 그다음 블루1 → 레드1 → 레드2 → 블루2 순서로 두 바퀴 돌며 고릅니다.", en: "This is the ban phase: each coach bans one champion. Then picks go Blue 1, Red 1, Red 2, Blue 2, twice round." },
  { target: "champs", ko: "챔피언을 누르고 아래 버튼으로 확정하세요. 아이콘은 종족과 직업입니다. 팀원과 같은 종족·직업을 모으면 시너지가 켜집니다. 싼 유닛도 챔피언이 되면 강하게 보정됩니다.", en: "Tap a champion and confirm below. The icons are origin and class; share them with your teammate to switch on synergies. Cheaper units are raised to champion strength." },
  { target: "timer", ko: "시간이 끝나면 자동으로 골라집니다. 세트마다 준비 시간에 보급 아이템 하나를 챔피언에게 장착하면 전투가 시작됩니다. 행운을 빕니다, 감독님!", en: "When time runs out, a pick is made for you. Before each set, give one supply item to a champion, then the fight begins. Good luck, coach!" },
];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function Tutorial({ onDone }: { onDone(): void }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const step = STEPS[index];

  useLayoutEffect(() => {
    const measure = () => {
      if (!step.target) {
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
    const timer = window.setInterval(measure, 400);
    return () => window.clearInterval(timer);
  }, [step.target]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "ArrowRight") next();
      if (e.key === "Escape") onDone();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const next = () => {
    if (index + 1 >= STEPS.length) onDone();
    else setIndex(index + 1);
  };

  // Text box below the hole when there is room, else above; centred when there is no hole.
  const box = { w: 420, h: 150 };
  let bx = 270;
  let by = 195;
  if (rect) {
    bx = Math.max(12, Math.min(960 - box.w - 12, rect.x + rect.w / 2 - box.w / 2));
    by = rect.y + rect.h + 10 + box.h < 540 ? rect.y + rect.h + 10 : Math.max(12, rect.y - box.h - 10);
  }
  const text = getLang() === "ko" ? step.ko : step.en;

  return (
    <div className="tut">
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
      <div className="tut-box" style={{ left: bx, top: by, width: box.w }}>
        <div className="tut-count">{index + 1} / {STEPS.length}</div>
        <p>{text}</p>
        <div className="row">
          <button className="btn small" onClick={onDone}>{t("skip")}</button>
          <button className="btn gold small" onClick={next}>{index + 1 >= STEPS.length ? t("done") : t("next")}</button>
        </div>
      </div>
    </div>
  );
}
