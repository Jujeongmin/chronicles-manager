import { useEffect, useLayoutEffect, useState } from "react";
import { getLang, t } from "../game/i18n";

// A guided first shop: dims the screen except one part at a time and says what it is for.
// Targets are elements marked data-tut="…". The practice match is paused meanwhile.

interface Step {
  target: string | null;
  ko: string;
  en: string;
}

const STEPS: Step[] = [
  { target: null, ko: "오토배틀 크로니클에 오신 걸 환영합니다! 4명이 각자 몬스터 팀을 꾸려 자동 전투로 겨루고, 마지막까지 살아남는 1명이 승리합니다.", en: "Welcome to Auto Battle Chronicles! Four players build monster teams that fight on their own. The last one standing wins." },
  { target: "shop", ko: "상점입니다. 카드를 보드나 대기석으로 끌어다 놓거나 눌러서 고용하세요. 오른쪽 위 숫자가 비용입니다. 카드 아래는 종족과 직업입니다.", en: "This is the shop. Drag a card onto the board or bench, or tap it, to hire. The corner number is its cost; below are its origin and class." },
  { target: "board", ko: "보드에 놓인 유닛만 싸웁니다. 오른쪽 열이 적과 가까운 전열입니다. 근접 유닛은 앞에, 원거리 유닛은 뒤에 두세요. 유닛은 끌어서 옮깁니다.", en: "Only units on the board fight. The right column faces the enemy: melee in front, ranged behind. Drag units to move them." },
  { target: "bench", ko: "대기석입니다. 같은 유닛을 3개 모으면 자동으로 합쳐져 별이 오르고 훨씬 강해집니다. 필요 없는 유닛은 상점으로 끌어 팔 수 있습니다.", en: "The bench. Three copies of a unit merge into a stronger ★2. Drag units you do not need onto the shop to sell them." },
  { target: "traits", ko: "같은 종족이나 직업을 모으면 시너지가 켜집니다. 2/4/6명에서 단계가 오릅니다. 마우스를 올리면 효과가 보입니다.", en: "Field units sharing an origin or class to switch on traits, stronger at 2/4/6. Hover a trait to read it." },
  { target: "level", ko: "레벨만큼 유닛을 출전시킵니다. 골드로 경험치를 사면 레벨이 오르고 비싼 카드도 잘 나옵니다. 골드 10마다 이자 1골드가 붙으니 모아두는 것도 전략입니다.", en: "You field as many units as your level. Buy XP with gold to level up and see pricier cards. Every 10 gold saved earns 1 interest." },
  { target: "items", ko: "몬스터 습격 라운드에서 아이템 재료를 얻습니다. 유닛에게 끌어다 주세요. 재료 2개를 한 유닛에 주면 완성 아이템이 됩니다.", en: "Monster rounds drop item parts. Drag them onto a unit; two parts on one unit combine into a finished item." },
  { target: "players", ko: "함께하는 플레이어들입니다. 누르면 그 사람의 보드를 정찰할 수 있습니다. 전투에서 지면 체력을 잃고, 0이 되면 탈락합니다.", en: "The other players. Tap one to scout their board. Losing a fight costs HP; at 0 you are out." },
  { target: "timer", ko: "시간이 끝나거나 모두 '준비 완료'를 누르면 전투가 시작됩니다. 전투 직전에 상대 팀이 잠시 보입니다. 행운을 빕니다!", en: "When time runs out or everyone is ready, the fight begins; you see the enemy team just before it starts. Good luck!" },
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
