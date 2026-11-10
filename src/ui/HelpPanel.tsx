import { useMemo, useState } from "react";
import { getLang, skillText, t, traitEffect, traitName, unitName } from "../game/i18n";
import { MAX_ITEMS } from "../game/rules/items";
import { MAX_LEVEL, PVE_ROUNDS, REROLL_COST, SHOP_MS, START_HP, XP_COST, XP_PER_BUY, rankDelta, shopOdds, xpToNext } from "../game/rules/match";
import { CLASSES, MELEE_REACH, ORIGINS, STAR_POWER, TRAIT_STEPS, UNITS, type Trait, type UnitDef } from "../game/rules/units";
import { itemIcon } from "../game/view/assets";
import { Icon, Price } from "./Icons";
import { Portrait } from "./Portrait";
import "../help.css";

// How to play: four tabs of pictures and short labels. Every number comes from the rules modules,
// so the page cannot drift from the game.

type Tab = "rules" | "growth" | "traits" | "units";

// Bilingual labels used only here.
const L = {
  rules: ["기본 규칙", "Basics"],
  growth: ["전투 및 성장", "Battle & Growth"],
  traits: ["시너지", "Synergies"],
  units: ["유닛 도감", "Unit Codex"],
  live4: ["4인 실시간 대전", "4-player live match"],
  botsFill: ["빈자리는 봇이 채웁니다", "Bots fill empty seats"],
  you: ["나", "You"],
  bot: ["봇", "Bot"],
  prep: ["준비", "Prepare"],
  buy: ["유닛 구매", "Buy units"],
  place: ["보드 배치", "Place"],
  fight: ["자동 전투", "Auto battle"],
  prepSub: ["카드를 사고 배치할 시간", "Time to shop and place"],
  buySub: ["상점 카드 5장, 새로고침", "5 shop cards, reroll"],
  placeSub: ["끌어다 놓기 · 오른쪽이 전열", "Drag and drop · right column is the front"],
  fightSub: ["손댈 것 없이 자동 진행", "Fights play out on their own"],
  lastOne: ["최후의 1인 승리", "Last one standing wins"],
  rankPts: ["순위별 랭크 점수", "Rank points by place"],
  monster: ["몬스터 습격", "Monster rounds"],
  monsterSub: ["모두 몬스터와 싸우고 아이템 재료를 얻습니다", "Everyone fights monsters and earns item parts"],
  roundWord: ["라운드", "Round"],
  merge: ["3개 모으면 합성", "Three of a kind merge"],
  mergeSub: ["체력·공격력 배율", "HP and attack multiplier"],
  goldTitle: ["골드와 이자", "Gold and interest"],
  baseIncome: ["라운드 수입", "Round income"],
  baseIncomeSub: ["1R 2 · 2~3R 3 · 이후 5", "R1 2 · R2-3 3 · then 5"],
  interestSub: ["10골드마다 +1, 최대 +5", "+1 per 10 gold, up to +5"],
  streakTitle: ["연승·연패 보너스", "Win and loss streaks"],
  streakSub: ["연승이든 연패든 똑같이 받습니다", "Wins and losses count the same"],
  inARow: ["연속", "in a row"],
  levelTitle: ["레벨 = 출전 인원", "Level = units on the board"],
  levelSub: ["라운드마다 경험치 +2 (2R부터)", "+2 XP every round (from round 2)"],
  xpNeed: ["필요 경험치", "XP to next"],
  odds: ["상점 등급 확률 (%)", "Shop odds by cost (%)"],
  hpTitle: ["체력과 탈락", "HP and elimination"],
  hpStart: ["시작 체력", "Starting HP"],
  hpLose: ["패배 피해 = 라운드 피해 + 살아남은 적 유닛 수", "Damage on a loss = round damage + enemy units left standing"],
  hpOut: ["체력 0이면 탈락", "Out at 0 HP"],
  roundDmg: ["라운드 피해", "Round damage"],
  itemsTitle: ["아이템", "Items"],
  itemsSub: ["재료 2개를 한 유닛에 주면 완성 아이템", "Two parts on one unit make a finished item"],
  itemsMax: ["유닛당 최대", "Per unit, up to"],
  origin: ["종족", "Origin"],
  cls: ["직업", "Class"],
  members: ["해당 유닛", "Units"],
  all: ["전체", "All"],
  cost: ["비용", "Cost"],
  count: ["종", "units"],
  atkSpeed: ["공격 속도", "Attacks/s"],
  skill: ["스킬", "Skill"],
  star: ["별", "Star"],
  pickUnit: ["유닛을 누르면 자세히 볼 수 있습니다", "Tap a unit for details"],
} as const;

function l(key: keyof typeof L): string {
  return L[key][getLang() === "ko" ? 0 : 1];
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
  return UNITS.filter((u) => u.origin === trait || u.cls === trait).sort((a, b) => a.cost - b.cost || a.id.localeCompare(b.id));
}

function Arrow() {
  return <i className="hp-arrow" aria-hidden="true" />;
}

function RulesTab() {
  const flow = [
    { key: "prep" as const, sub: "prepSub" as const, art: <div className="mini-timer"><i /><span>{SHOP_MS / 1000}s</span></div> },
    {
      key: "buy" as const,
      sub: "buySub" as const,
      art: (
        <div className="mini-card c1">
          <Portrait id="boar_club" width={52} height={42} scale={1} />
          <span className="mini-price"><Price n={1} /></span>
        </div>
      ),
    },
    {
      key: "place" as const,
      sub: "placeSub" as const,
      art: <div className="mini-board">{Array.from({ length: 12 }, (_, i) => <i key={i} className={i === 3 || i === 7 ? "on" : i % 4 === 3 ? "front" : ""} />)}</div>,
    },
    {
      key: "fight" as const,
      sub: "fightSub" as const,
      art: (
        <div className="mini-vs">
          <span className="flip"><Portrait id="fox_warrior_sword" width={40} height={44} scale={1} /></span>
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
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`hp-seat${i === 0 ? " me" : ""}`}>{i === 0 ? l("you") : l("bot")}</span>
          ))}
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
            <b className="hp-big">{l("lastOne")}</b>
            <div className="hp-sub">{l("rankPts")}</div>
            <div className="hp-places">
              {[1, 2, 3, 4].map((p) => (
                <span key={p} className={rankDelta(p) > 0 ? "up" : "down"}>#{p} <b>{rankDelta(p) > 0 ? "+" : ""}{rankDelta(p)}</b></span>
              ))}
            </div>
          </div>
        </div>
        <div className="hp-box">
          <b>{l("monster")}</b>
          <div className="hp-sub">{l("monsterSub")}</div>
          <div className="hp-chips">{PVE_ROUNDS.map((r) => <span key={r}>{r}R</span>)}</div>
        </div>
      </div>
    </div>
  );
}

function GrowthTab() {
  const levels = Array.from({ length: MAX_LEVEL }, (_, i) => i + 1);
  return (
    <div className="hp-growth">
      <section className="hp-box">
        <h3>{l("merge")}</h3>
        <div className="hp-merge">
          {[1, 2].map((star) => (
            <div key={star} className="hp-merge-row">
              {[0, 1, 2].map((k) => (
                <span key={k} className="hp-unit">
                  <Portrait id="lizard_warrior_spear" width={46} height={46} scale={1} />
                  <i className="hp-star">{"★".repeat(star)}</i>
                </span>
              ))}
              <Arrow />
              <span className="hp-unit big">
                <Portrait id="lizard_warrior_spear" width={66} height={62} scale={2} />
                <i className="hp-star">{"★".repeat(star + 1)}</i>
              </span>
              <span className="hp-mult">×{STAR_POWER[star + 1]}</span>
            </div>
          ))}
          <div className="hp-sub">{l("mergeSub")}</div>
        </div>
      </section>

      <section className="hp-box">
        <h3><Icon name="coin" size={16} /> {l("goldTitle")}</h3>
        <div className="hp-kv"><span>{l("baseIncome")}</span><span className="hp-sub">{l("baseIncomeSub")}</span></div>
        <div className="hp-interest">
          {[10, 20, 30, 40, 50].map((g, i) => (
            <div key={g}><span className="hp-coin"><Icon name="coin" size={14} />{g}</span><i className="on" /><b>+{i + 1}</b></div>
          ))}
        </div>
        <div className="hp-sub">{l("interestSub")}</div>
        <h3 className="hp-gap">{l("streakTitle")}</h3>
        <div className="hp-streaks">
          {[[2, 1], [4, 2], [5, 3]].map(([n, g]) => (
            <span key={n}><b>{n}{n === 5 ? "+" : ""}</b> {l("inARow")} <Price n={g} plus /></span>
          ))}
        </div>
        <div className="hp-sub">{l("streakSub")}</div>
      </section>

      <section className="hp-box">
        <h3><Icon name="xp" size={16} /> {l("levelTitle")}</h3>
        <div className="hp-chips">
          <span><Icon name="xp" size={12} /> +{XP_PER_BUY} <Price n={XP_COST} /></span>
          <span><Icon name="reroll" size={12} /> <Price n={REROLL_COST} /></span>
        </div>
        <div className="hp-sub">{l("levelSub")}</div>
        <table className="hp-odds">
          <thead>
            <tr>
              <th>Lv</th>
              <th>{l("xpNeed")}</th>
              {[1, 2, 3, 4, 5].map((c) => <th key={c} className={`cost-${c}`}><Price n={c} /></th>)}
            </tr>
          </thead>
          <tbody>
            {levels.map((lv) => (
              <tr key={lv}>
                <td>{lv}</td>
                <td>{xpToNext(lv) || "MAX"}</td>
                {shopOdds(lv).map((p, c) => <td key={c} className={p ? `cost-${c + 1}` : "zero"}>{p || "·"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="hp-sub">{l("odds")}</div>
      </section>

      <section className="hp-box">
        <h3><Icon name="heart" size={16} /> {l("hpTitle")}</h3>
        <div className="hp-kv"><span>{l("hpStart")}</span><b className="hp-hp">{START_HP}</b></div>
        <div className="hp-sub">{l("hpLose")}</div>
        <div className="hp-dmg">
          {[["1-6", 1], ["7-11", 2], ["12-16", 5], ["17-20", 8], ["21+", 12]].map(([r, d]) => (
            <div key={r}><span>{r}R</span><b>-{d}</b></div>
          ))}
        </div>
        <div className="hp-sub">{l("roundDmg")} · {l("hpOut")}</div>
        <h3 className="hp-gap">{l("itemsTitle")}</h3>
        <div className="hp-items">
          <i style={itemIcon("sword")} />
          <span>+</span>
          <i style={itemIcon("bow")} />
          <Arrow />
          <i className="done" style={itemIcon("bow+sword")} />
        </div>
        <div className="hp-sub">{l("itemsSub")} · {l("itemsMax")} {MAX_ITEMS}</div>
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
                <em>{isOrigin ? l("origin") : l("cls")} · {members.length}{getLang() === "ko" ? l("count") : ` ${l("count")}`}</em>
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
                    <button key={u.id} className={`hp-member c${u.cost}`} onClick={() => onPick(trait)} title={unitName(u.id)}>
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
          <span className={`hp-cost c${def.cost}`}><Price n={def.cost} /></span>
        </div>
        <div className="hp-tags">
          <span>{traitName(def.origin)}</span>
          <span>{traitName(def.cls)}</span>
          <span>{def.range > MELEE_REACH ? t("ranged") : t("melee")}</span>
        </div>
        <table className="hp-stats">
          <thead>
            <tr><th />{[1, 2, 3].map((s) => <th key={s} className="hp-star">{"★".repeat(s)}</th>)}</tr>
          </thead>
          <tbody>
            <tr><td>{t("hp")}</td>{[1, 2, 3].map((s) => <td key={s}>{Math.floor(def.hp * STAR_POWER[s])}</td>)}</tr>
            <tr><td>{t("attack")}</td>{[1, 2, 3].map((s) => <td key={s}>{Math.floor(def.atk * STAR_POWER[s])}</td>)}</tr>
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
    () => UNITS.filter((u) => (!cost || u.cost === cost) && (!trait || u.origin === trait || u.cls === trait)).sort((a, b) => a.cost - b.cost || a.origin.localeCompare(b.origin)),
    [cost, trait],
  );
  const def = picked ? UNITS.find((u) => u.id === picked) : undefined;
  return (
    <div className="hp-units">
      <div className="hp-filters">
        <div className="hp-filter-row">
          <span className="hp-filter-label">{l("cost")}</span>
          {[0, 1, 2, 3, 4, 5].map((c) => (
            <button key={c} className={`hp-fchip${cost === c ? " on" : ""}${c ? ` c${c}` : ""}`} onClick={() => setCost(c)}>{c ? <Price n={c} /> : l("all")}</button>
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
      <div className="hp-sub">{list.length}{getLang() === "ko" ? l("count") : ` ${l("count")}`} · {l("pickUnit")}</div>
      <div className="hp-grid">
        {list.map((u) => (
          <button key={u.id} className={`hp-ucard c${u.cost}${picked === u.id ? " on" : ""}`} onClick={() => setPicked(u.id)}>
            <span className="hp-ucard-art"><Portrait id={u.id} width={64} height={56} scale={1} /></span>
            <span className={`hp-cost c${u.cost}`}><Price n={u.cost} /></span>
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
