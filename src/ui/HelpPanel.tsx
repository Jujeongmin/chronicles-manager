import { useMemo, useState } from "react";
import { register, say, skillText, t, traitEffect, traitName, unitName, type Pair } from "../game/i18n";
import { MAX_ITEMS } from "../game/rules/items";
import { BAN_MS, CHAMP_BOOST, CHAMP_TUNE, ITEM_OFFER, isChampion, PICK_MS, PICK_ORDER, PLAN_MS, rankDelta } from "../game/rules/match";
import { CLASSES, MELEE_REACH, ORIGINS, TRAIT_STEPS, UNITS, type Cost, type Trait, type UnitDef } from "../game/rules/units";
import { GOLD_RANKED_LOSS, GOLD_RANKED_WIN } from "../game/rules/service";
import { itemIcon } from "../game/view/assets";
import { Icon } from "./Icons";
import { Portrait } from "./Portrait";
import "../help.css";

// How to play: four tabs of pictures and short labels. Every number comes from the rules modules,
// so the page cannot drift from the game.

type Tab = "rules" | "growth" | "traits" | "units";

// Bilingual labels used only here.
const L = register("help", {
  rules: ["기본 규칙", "Basics"],
  growth: ["밴픽과 세트", "Draft & Sets"],
  traits: ["시너지", "Synergies"],
  units: ["챔피언 도감", "Champions"],
  live4: ["원정: 단계를 하나씩 돌파하세요", "Expedition: clear stage after stage"],
  botsFill: ["나 + 봇 팀원 vs 적 감독 2명 · 단판 승부 · 이기면 다음 단계, 목숨 3개", "You + a bot mate vs two enemy coaches · one set · win to go on, 3 lives"],
  pvpBest: ["PvP 2대2: 3판 2선승", "PvP 2v2: best of three"],
  you: ["나", "You"],
  mate: ["팀원", "Mate"],
  foe: ["상대", "Rival"],
  ban: ["밴", "Ban"],
  pick: ["픽", "Pick"],
  supply: ["보급", "Supply"],
  fight: ["자동 전투", "Auto battle"],
  banSub: ["감독마다 1명 금지", "Each coach bans one"],
  pickSub: ["감독마다 챔피언 2명", "Two champions per coach"],
  supplySub: ["세트마다 아이템 1개", "One item each set"],
  fightSub: ["4대4로 자동 진행", "Four against four, on its own"],
  bestOf: ["3판 2선승", "Best of three"],
  rankPts: ["승패별 랭크 점수", "Rank points"],
  winWord: ["승리", "Win"],
  loseWord: ["패배", "Loss"],
  surrender: ["항복한 감독은 팀 결과와 관계없이 패배로 기록됩니다", "A coach who surrenders takes a loss whatever the team does"],
  leaveTitle: ["재접속과 항복", "Refresh and surrender"],
  rejoinText: ["새로고침해도 20초 안에 돌아오면 자리가 그대로예요. 그동안은 봇이 대신 지휘해요", "Refreshed? Back within 20 seconds and your seat is yours; a bot coaches meanwhile"],
  orderTitle: ["픽 순서", "Pick order"],
  orderSub: ["블루1 → 레드1 → 레드2 → 블루2, 두 바퀴. 차례마다", "Blue 1, Red 1, Red 2, Blue 2, twice round. Each turn"],
  blue: ["블루", "Blue"],
  red: ["레드", "Red"],
  supplyTitle: ["보급 아이템", "Supply items"],
  supplyText: ["세트 준비 시간마다 아이템 후보가 나옵니다. 하나를 골라 내 챔피언에게 장착하세요", "Before each set you are offered items. Take one and give it to one of your champions"],
  perChamp: ["챔피언당 최대", "Per champion, up to"],
  boostTitle: ["챔피언 보정", "Champion boost"],
  boostText: ["등급이 낮은 챔피언일수록 체력·공격력이 더 올라, 높은 등급과 겨룰 수 있어요", "Lower-tier champions get more health and attack, so any champion can stand with a higher tier"],
  growthText: ["성장: 레벨 1~10(5부터 골드와 조각), 각성 ★1~3(조각). 레벨과 각성은 모든 모드에서 강해집니다", "Growth: levels 1-10 (from 5, gold and shards), stars 1-3 (shards). Both count in every mode"],
  chestText: ["상점: 무료 상자(4시간마다), 골드 상자, 크리스탈 고급 상자(30번째 확정 해금). 조각 30개면 미보유 챔피언 해금. 확률은 상점의 확률 정보에서", "Store: a free chest every 4 hours, gold chests, crystal grand chests (an unlock guaranteed by the 30th). 30 shards unlock a champion. Odds are in the store"],
  lineTitle: ["자동 배치", "Line-up"],
  lineText: ["근접 챔피언은 앞줄, 원거리 챔피언은 뒷줄에 자동으로 섭니다", "Melee champions stand in front, ranged ones behind"],
  origin: ["종족", "Origin"],
  cls: ["직업", "Class"],
  all: ["전체", "All"],
  cost: ["등급", "Tier"],
  atkSpeed: ["공격 속도", "Attacks/s"],
  skill: ["스킬", "Skill"],
  goldShop: ["기본 8명 외의 챔피언은 상점에서 사고, 가진 챔피언은 골드로 Lv.5까지 강화해요", "Buy champions beyond your 8 starters, and level up the ones you own (to Lv.5) with gold"],
  goldWord: ["골드", "gold"],
  expeditionText: ["원정: 혼자서 단판 승부를 이어가요. 단계마다 적이 강해지고 목숨은 3개", "Expedition: solo one-set fights; foes grow stronger each stage, 3 lives"],
  recordText: ["빈자리에는 다른 유저의 실제 플레이 기록이 '기록' 코치로 들어와요", "Empty seats take other players' recorded play as Record coaches"],
  pickUnit: ["챔피언을 누르면 자세히 볼 수 있습니다", "Tap a champion for details"],
  secN: ["{n}초", "{n}s"],
  membersN: ["해당 챔피언 {n}명", "Champions {n}"],
  countN: ["{n}명", "{n} champions"],
} satisfies Record<string, Pair>);

function l(key: keyof typeof L, vars?: Record<string, string | number>): string {
  return say(`help.${key}`, vars);
}

// Per-step values pulled from the trait sentence ("... +15% / +30% / +50%").
function stepValues(trait: Trait): string[] {
  const parts = traitEffect(trait).split(" / ");
  if (parts.length !== TRAIT_STEPS[trait].length) return [];
  return parts.map((p, i) => {
    const nums = p.match(/[+-]?\d+(\.\d+)?%?/g) ?? [""];
    return i === 0 ? nums[nums.length - 1] : nums[0];
  });
}

function membersOf(trait: Trait): UnitDef[] {
  return UNITS.filter((u) => isChampion(u.id) && (u.origin === trait || u.cls === trait)).sort((a, b) => a.cost - b.cost || a.id.localeCompare(b.id));
}

function Arrow() {
  return <i className="hp-arrow" aria-hidden="true" />;
}

function RulesTab() {
  const flow = [
    { key: "ban" as const, sub: "banSub" as const, art: <div className="mini-vs"><Portrait id="ogre_chief" width={52} height={48} scale={1} /><b className="mini-x">X</b></div> },
    {
      key: "pick" as const,
      sub: "pickSub" as const,
      art: (
        <div className="mini-vs">
          <Portrait id="valkyrie" width={44} height={48} scale={1} />
          <Portrait id="fox_warrior_sword" width={44} height={48} scale={1} />
        </div>
      ),
    },
    { key: "supply" as const, sub: "supplySub" as const, art: <div className="hp-items"><i className="done" style={itemIcon("bow+sword")} /></div> },
    {
      key: "fight" as const,
      sub: "fightSub" as const,
      art: (
        <div className="mini-vs">
          <span className="flip"><Portrait id="white_lion_knight" width={40} height={44} scale={1} /></span>
          <b>VS</b>
          <Portrait id="ogre_club" width={40} height={44} scale={1} />
        </div>
      ),
    },
  ];
  return (
    <div className="hp-rules">
      <div className="hp-hero">
        <div className="hp-seats">
          <span className="hp-seat me">{l("you")}</span>
          <span className="hp-seat me">{l("mate")}</span>
          <span className="hp-seat foe">{l("foe")}</span>
          <span className="hp-seat foe">{l("foe")}</span>
        </div>
        <div>
          <div className="hp-big">{l("live4")}</div>
          <div className="hp-sub">{l("botsFill")}</div>
        </div>
      </div>

      <div className="hp-flow">
        {flow.map((s, i) => (
          <div key={s.key} className="hp-flow-item">
            <div className="hp-step">
              <span className="hp-num">{i + 1}</span>
              <div className="hp-art">{s.art}</div>
              <b>{l(s.key)}</b>
              <span className="hp-sub">{l(s.sub)}</span>
            </div>
            {i < flow.length - 1 && <Arrow />}
          </div>
        ))}
      </div>

      <div className="hp-row2">
        <div className="hp-box win">
          <div className="hp-crown">★</div>
          <div>
            <b className="hp-big">{l("pvpBest")}</b>
            <div className="hp-sub">{l("rankPts")}</div>
            <div className="hp-places">
              <span className="up">{l("winWord")} <b>+{rankDelta(1)}</b></span>
              <span className="down">{l("loseWord")} <b>{rankDelta(2)}</b></span>
            </div>
          </div>
        </div>
        <div className="hp-box">
          <b>{l("leaveTitle")}</b>
          <div className="hp-sub">{l("rejoinText")}</div>
          <div className="hp-sub">{l("surrender")}</div>
        </div>
      </div>
    </div>
  );
}

function GrowthTab() {
  const order = PICK_ORDER.map((seat) => (seat < 2 ? { team: "blue", n: seat + 1 } : { team: "red", n: seat - 1 }));
  return (
    <div className="hp-growth">
      <section className="hp-box">
        <h3>{l("orderTitle")}</h3>
        <div className="hp-order">
          {order.map((o, i) => (
            <span key={i} className={`hp-order-step ${o.team}`}>{l(o.team === "blue" ? "blue" : "red")}{o.n}</span>
          ))}
        </div>
        <div className="hp-sub">{l("orderSub")} {l("secN", { n: PICK_MS / 1000 })} · {l("ban")} {l("secN", { n: BAN_MS / 1000 })}</div>
        <h3 className="hp-gap">{l("lineTitle")}</h3>
        <div className="hp-sub">{l("lineText")}</div>
      </section>

      <section className="hp-box">
        <h3>{l("supplyTitle")}</h3>
        <div className="hp-items">
          {["sword+sword", "bow+vest", "rod+tear"].slice(0, ITEM_OFFER).map((id) => <i key={id} className="done" style={itemIcon(id)} />)}
        </div>
        <div className="hp-sub">{l("supplyText")} · {l("secN", { n: PLAN_MS / 1000 })} · {l("perChamp")} {MAX_ITEMS}</div>
      </section>

      <section className="hp-box">
        <h3>{l("boostTitle")}</h3>
        <div className="hp-dmg">
          {([1, 2, 3, 4, 5] as Cost[]).map((c) => (
            <div key={c}><span className={`cost-${c}`}>{c}</span><b className="boost">×{CHAMP_BOOST[c]}</b></div>
          ))}
        </div>
        <div className="hp-sub">{l("boostText")}</div>
        <div className="hp-sub">{l("growthText")}</div>
        <div className="hp-sub">{l("chestText")}</div>
      </section>

      <section className="hp-box">
        <h3>{l("rankPts")}</h3>
        <div className="hp-places">
          <span className="up">{l("winWord")} <b>+{rankDelta(1)}</b></span>
          <span className="down">{l("loseWord")} <b>{rankDelta(2)}</b></span>
        </div>
        <div className="hp-sub">{l("winWord")} {GOLD_RANKED_WIN} · {l("loseWord")} {GOLD_RANKED_LOSS} {l("goldWord")}. {l("goldShop")}</div>
        <div className="hp-sub">{l("expeditionText")}</div>
        <div className="hp-sub">{l("recordText")}</div>
      </section>
    </div>
  );
}

function TraitsTab({ onPick }: { onPick(trait: Trait): void }) {
  const [open, setOpen] = useState<Trait | null>(null);
  return (
    <div className="hp-traits">
      {([...ORIGINS, ...CLASSES] as Trait[]).map((trait) => {
        const members = membersOf(trait);
        const values = stepValues(trait);
        const isOrigin = (ORIGINS as Trait[]).includes(trait);
        const expanded = open === trait;
        return (
          <div key={trait} className={`hp-trait${expanded ? " open" : ""}`}>
            <button className="hp-trait-head" onClick={() => setOpen(expanded ? null : trait)} aria-expanded={expanded}>
              <span className="hp-trait-icon"><Portrait id={members[members.length - 1]?.id ?? members[0].id} width={44} height={44} scale={1} /></span>
              <span className="hp-trait-name">
                <b>{traitName(trait)}</b>
                <em>{isOrigin ? l("origin") : l("cls")} · {l("membersN", { n: members.length })}</em>
              </span>
              <span className="hp-steps">
                {TRAIT_STEPS[trait].map((n, i) => (
                  <span key={n} className="hp-stepbadge"><b>{n}</b>{values[i] && <em>{values[i]}</em>}</span>
                ))}
              </span>
            </button>
            {expanded && (
              <div className="hp-trait-body">
                <div className="hp-effect">{traitEffect(trait)}</div>
                <div className="hp-members">
                  {members.map((u) => (
                    <button key={u.id} className={`hp-member c${u.cost}`} onClick={() => onPick(trait)} aria-label={unitName(u.id)}>
                      <Portrait id={u.id} width={40} height={40} scale={1} />
                      <span>{u.cost}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function UnitDetail({ def, onClose }: { def: UnitDef; onClose(): void }) {
  return (
    <div className="hp-detail">
      <button className="btn tiny hp-detail-close" onClick={onClose}>{t("close")}</button>
      <div className={`hp-detail-art c${def.cost}`}><Portrait id={def.id} width={120} height={110} scale={2} /></div>
      <div className="hp-detail-body">
        <div className="hp-detail-name">
          <b>{unitName(def.id)}</b>
          <span className={`hp-cost c${def.cost}`}>{def.cost}</span>
        </div>
        <div className="hp-tags">
          <span>{traitName(def.origin)}</span>
          <span>{traitName(def.cls)}</span>
          <span>{def.range > MELEE_REACH ? t("ranged") : t("melee")}</span>
        </div>
        <table className="hp-stats">
          <tbody>
            <tr><td>{t("hp")}</td><td>{Math.floor(def.hp * CHAMP_BOOST[def.cost] * (CHAMP_TUNE[def.id] ?? 1))}</td></tr>
            <tr><td>{t("attack")}</td><td>{Math.floor(def.atk * CHAMP_BOOST[def.cost] * (CHAMP_TUNE[def.id] ?? 1))}</td></tr>
          </tbody>
        </table>
        <div className="hp-kv"><span>{t("armor")}</span><b>{def.armor}</b></div>
        <div className="hp-kv"><span>{l("atkSpeed")}</span><b>{(20 / def.interval).toFixed(2)}</b></div>
        <div className="hp-kv"><span>{t("manaWord")}</span><b>{def.startMana}/{def.mana}</b></div>
        <div className="hp-skill"><span>{l("skill")}</span>{skillText(def.skill)}</div>
      </div>
    </div>
  );
}

function UnitsTab({ trait, setTrait }: { trait: Trait | null; setTrait(t: Trait | null): void }) {
  const [cost, setCost] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const list = useMemo(
    () => UNITS.filter((u) => isChampion(u.id) && (!cost || u.cost === cost) && (!trait || u.origin === trait || u.cls === trait)).sort((a, b) => a.cost - b.cost || a.origin.localeCompare(b.origin)),
    [cost, trait],
  );
  const def = picked ? UNITS.find((u) => u.id === picked) : undefined;
  return (
    <div className="hp-units">
      <div className="hp-filters">
        <div className="hp-filter-row">
          <span className="hp-filter-label">{l("cost")}</span>
          {[0, 1, 2, 3, 4, 5].map((c) => (
            <button key={c} className={`hp-fchip${cost === c ? " on" : ""}${c ? ` c${c}` : ""}`} onClick={() => setCost(c)}>{c ? c : l("all")}</button>
          ))}
        </div>
        <div className="hp-filter-row">
          <span className="hp-filter-label">{l("origin")}</span>
          <button className={`hp-fchip${!trait ? " on" : ""}`} onClick={() => setTrait(null)}>{l("all")}</button>
          {ORIGINS.map((o) => <button key={o} className={`hp-fchip${trait === o ? " on" : ""}`} onClick={() => setTrait(trait === o ? null : o)}>{traitName(o)}</button>)}
        </div>
        <div className="hp-filter-row">
          <span className="hp-filter-label">{l("cls")}</span>
          {CLASSES.map((c) => <button key={c} className={`hp-fchip${trait === c ? " on" : ""}`} onClick={() => setTrait(trait === c ? null : c)}>{traitName(c)}</button>)}
        </div>
      </div>
      <div className="hp-sub">{l("countN", { n: list.length })} · {l("pickUnit")}</div>
      <div className="hp-grid">
        {list.map((u) => (
          <button key={u.id} className={`hp-ucard c${u.cost}${picked === u.id ? " on" : ""}`} onClick={() => setPicked(u.id)}>
            <span className="hp-ucard-art"><Portrait id={u.id} width={64} height={56} scale={1} /></span>
            <span className={`hp-cost c${u.cost}`}>{u.cost}</span>
            <span className="hp-ucard-name">{unitName(u.id)}</span>
            <span className="hp-ucard-tags">{traitName(u.origin)} · {traitName(u.cls)}</span>
          </button>
        ))}
      </div>
      {def && <UnitDetail def={def} onClose={() => setPicked(null)} />}
    </div>
  );
}

export function HelpPanel({ onClose, onTutorial }: { onClose(): void; onTutorial(): void }) {
  const [tab, setTab] = useState<Tab>("rules");
  const [trait, setTrait] = useState<Trait | null>(null);
  const tabs: Tab[] = ["rules", "growth", "traits", "units"];
  return (
    <div className="modal">
      <div className="panel help-panel" role="dialog" aria-label={t("howTo")}>
        <header className="hp-head">
          <h2>{t("howTo")}</h2>
          <nav className="hp-tabs" role="tablist">
            {tabs.map((k) => (
              <button key={k} role="tab" aria-selected={tab === k} className={`hp-tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>{l(k)}</button>
            ))}
          </nav>
          <button className="btn small hp-x" onClick={onClose} aria-label={t("close")}>✕</button>
        </header>
        <div className="hp-body" key={tab}>
          {tab === "rules" && <RulesTab />}
          {tab === "growth" && <GrowthTab />}
          {tab === "traits" && <TraitsTab onPick={(tr) => { setTrait(tr); setTab("units"); }} />}
          {tab === "units" && <UnitsTab trait={trait} setTrait={setTrait} />}
        </div>
        <footer className="hp-foot">
          <button className="btn" onClick={onTutorial}>{t("tutorial")}</button>
          <button className="btn gold" onClick={onClose}>{t("close")}</button>
        </footer>
      </div>
    </div>
  );
}
