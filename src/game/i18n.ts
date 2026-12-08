import ja from "../locales/ja.json";
import zhHans from "../locales/zh-Hans.json";
import zhHant from "../locales/zh-Hant.json";
import { SPECIAL_TEXT, STAT_TEXT } from "./rules/items";

// Every word the player reads. Rules code returns codes (error codes, ids); screens turn them into
// text here. The chosen language is a per-viewer setting in localStorage.
//
// Korean and English are written side by side as [ko, en] pairs, each pair under a key
// ("text.start", "unit.valkyrie", "help.rules"). Japanese and Chinese live in src/locales/<lang>.json
// by the same keys; a key missing there shows the English. tests/locales.test.ts checks that every
// key is translated and keeps its {placeholders}.

export type Lang = "ko" | "en" | "ja" | "zh-Hant" | "zh-Hans";

// In the order the language buttons show them, each by its own name.
// `short` is for the title's small buttons.
export const LANGS: { id: Lang; label: string; short: string }[] = [
  { id: "ko", label: "한국어", short: "한국어" },
  { id: "en", label: "English", short: "EN" },
  { id: "ja", label: "日本語", short: "日本語" },
  { id: "zh-Hant", label: "繁體中文", short: "繁中" },
  { id: "zh-Hans", label: "简体中文", short: "简中" },
];

export type ExtraLang = "ja" | "zh-Hant" | "zh-Hans";
export const EXTRA: Record<ExtraLang, Record<string, string>> = { ja, "zh-Hant": zhHant, "zh-Hans": zhHans };

function isLang(value: unknown): value is Lang {
  return LANGS.some((l) => l.id === value);
}

// The browser's language, else English.
export function langOf(browser: string): Lang {
  const b = browser.toLowerCase();
  if (b.startsWith("ko")) return "ko";
  if (b.startsWith("ja")) return "ja";
  if (b.startsWith("zh")) return /hant|tw|hk|mo/.test(b) ? "zh-Hant" : "zh-Hans";
  return "en";
}

const LANG_KEY = "abc-lang";

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (isLang(saved)) return saved;
  } catch {
    // Blocked storage: fall through to the browser language.
  }
  return typeof navigator !== "undefined" && navigator.language ? langOf(navigator.language) : "en";
}

let lang: Lang = initialLang();
// The page's lang picks the right Han glyphs and the CJK fonts in index.css.
if (typeof document !== "undefined") document.documentElement.lang = lang;
const listeners = new Set<() => void>();

export function getLang(): Lang {
  return lang;
}

export function setLang(next: Lang): void {
  lang = next;
  if (typeof document !== "undefined") document.documentElement.lang = next;
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch {
    // Not worth failing over.
  }
  for (const l of listeners) l();
}

// The pixel face for kana and Han characters in canvas text (index.css loads it for the page's lang),
// with a trailing comma; "" for Korean and English.
export function cjkFont(): string {
  return lang === "ja" ? `"CM Pixel JA", ` : lang === "zh-Hant" ? `"CM Pixel TC", ` : lang === "zh-Hans" ? `"CM Pixel SC", ` : "";
}

export function onLangChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export type Pair = [ko: string, en: string];

// Every pair the game shows, by key.
export const SOURCE: Record<string, Pair> = {};

// Files the [ko, en] pairs of a table under `ns.key`, and gives the table back.
export function register<T extends Record<string, Pair>>(ns: string, table: T): T {
  for (const [k, pair] of Object.entries(table)) SOURCE[`${ns}.${k}`] = pair;
  return table;
}

// The text under a key in the viewer's language, with {name} placeholders filled. A key with no text
// at all shows nothing (and warns): never a bare key.
export function say(key: string, vars?: Record<string, string | number>): string {
  const pair = SOURCE[key];
  if (!pair) {
    console.warn(`[i18n] missing key: ${key}`);
    return "";
  }
  const raw = lang === "ko" ? pair[0] : lang === "en" ? pair[1] : (EXTRA[lang][key] ?? pair[1]);
  return vars ? raw.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole)) : raw;
}

// say() for keys made from ids that may have no text: the fallback then.
function sayOr(key: string, fallback: string): string {
  return SOURCE[key] ? say(key) : fallback;
}

const UNIT_NAMES: Record<string, Pair> = register("unit", {
  boar_club: ["곤봉 멧돼지", "Club Boar"],
  boar_spiked_club: ["가시곤봉 멧돼지", "Spiked Boar"],
  boar_hammer: ["망치 멧돼지", "Hammer Boar"],
  boar_gauntlet: ["건틀릿 멧돼지", "Gauntlet Boar"],
  boar_undead_mage: ["망자 멧돼지 술사", "Undead Boar Mage"],
  boar_demon_mace: ["마귀철퇴 멧돼지", "Demon Mace Boar"],
  boar_chief: ["멧돼지 족장", "Boar Chief"],
  fox_warrior_sword: ["여우 검사", "Fox Swordsman"],
  fox_warrior_daggers: ["쌍단검 여우", "Dagger Fox"],
  fox_warrior_lantern: ["등불 여우", "Lantern Fox"],
  fox_warrior_twinblade: ["쌍검 여우", "Twinblade Fox"],
  fox_warrior_hookaxe: ["갈고리도끼 여우", "Hookaxe Fox"],
  fox_warrior_chief: ["여우 족장", "Fox Chief"],
  lizard_warrior_shield: ["방패 도마뱀", "Shield Lizard"],
  lizard_warrior_spear: ["창 도마뱀", "Spear Lizard"],
  lizard_warrior_scimitar: ["언월도 도마뱀", "Scimitar Lizard"],
  lizard_warrior_flame_scythe: ["화염낫 도마뱀", "Flame Scythe Lizard"],
  lizard_warrior_horned: ["뿔 도마뱀", "Horned Lizard"],
  lizard_warrior_inferno: ["업화 도마뱀", "Inferno Lizard"],
  ogre_club: ["곤봉 오우거", "Club Ogre"],
  ogre_archer: ["궁수 오우거", "Ogre Archer"],
  ogre_bomber: ["폭탄 오우거", "Ogre Bomber"],
  ogre_greatsword: ["대검 오우거", "Greatsword Ogre"],
  ogre_witch: ["오우거 마녀", "Ogre Witch"],
  ogre_chief: ["오우거 대족장", "Ogre Chieftain"],
  ghost_knight_sword: ["유령 검사", "Ghost Swordsman"],
  ghost_knight_dagger: ["유령 단검수", "Ghost Dagger"],
  ghost_knight_wisp: ["유령 도깨비불", "Ghost Wisp"],
  ghost_knight_lancer: ["유령 창기병", "Ghost Lancer"],
  ghost_knight_greatsword: ["유령 대검사", "Ghost Greatsword"],
  ghost_knight_rider: ["유령 마상기사", "Ghost Rider"],
  jelly_spirit_leaf: ["잎사귀 정령", "Leaf Spirit"],
  jelly_spirit_warrior: ["젤리 전사", "Jelly Warrior"],
  jelly_spirit_ice_plant: ["얼음꽃 정령", "Ice Bloom"],
  jelly_spirit_priestess: ["젤리 사제", "Jelly Priestess"],
  jelly_spirit_wolf_warrior: ["늑대 정령 전사", "Wolf Spirit"],
  jelly_spirit_crystal_golem: ["수정 골렘", "Crystal Golem"],
  scarecrow_doll: ["허수아비 인형", "Scarecrow Doll"],
  scarecrow_duelist: ["허수아비 결투가", "Scarecrow Duelist"],
  scarecrow_ice_swordsman: ["서리 허수아비 검사", "Frost Swordsman"],
  scarecrow_ice_warrior: ["서리 허수아비 전사", "Frost Warrior"],
  scarecrow_yeti: ["허수아비 설인", "Scarecrow Yeti"],
  scarecrow_dark_witch: ["어둠 허수아비 마녀", "Dark Witch"],
  valkyrie: ["발키리", "Valkyrie"],
  white_lion_knight: ["백사자 기사", "White Lion Knight"],
  sea_god_ran: ["바다의 신 란", "Ran, Sea Goddess"],
  hela_phantom: ["헬라 팬텀", "Hela Phantom"],
  verdandi: ["베르단디", "Verdandi"],
  wing_knight: ["날개 기사", "Wing Knight"],
});

export function unitName(id: string): string {
  return UNIT_NAMES[id] ? say(`unit.${id}`) : id;
}

const TEXT = register("text", {
  // Title
  start: ["PvP 대전", "PvP Match"],
  practice: ["연습", "Practice"],
  ranking: ["랭킹", "Ranking"],
  howTo: ["게임 방법", "How to Play"],
  // Expedition
  expedition: ["원정", "Expedition"],
  expeditionSub: ["강해지는 적과 연승 도전", "Win on against ever stronger foes"],
  livesWord: ["목숨", "Lives"],
  expRun: ["진행 중", "Under way"],
  expNewRun: ["새 원정", "New run"],
  pickNameShort: ["닉네임 정하기", "Set name"],
  expStepDraft: ["챔피언 고르기", "Pick champions"],
  expStepSupply: ["아이템 장착", "Equip items"],
  expStepFight: ["자동 전투", "Auto battle"],
  expStart: ["원정 출발", "Start Expedition"],
  expContinue: ["원정 이어하기", "Continue Expedition"],
  expHowTitle: ["원정은 이렇게 해요", "How an expedition works"],
  expHowLead: ["당신은 감독! 직접 싸우지 않아요. 챔피언을 고르고 준비시키면 알아서 싸워요.", "You are the coach: you don't fight. Choose and prepare your champions, and they fight on their own."],
  expHow1: ["고르기: 적 챔피언 1명을 금지하고, 내 챔피언 2명을 골라요", "Pick: ban one enemy champion, then pick two of yours"],
  expHow2: ["준비: 작전을 정하고 아이템을 장착해요", "Prepare: choose orders and equip an item"],
  expHow3: ["전투: 자동으로 싸워요. 적을 모두 쓰러뜨리면 클리어!", "Battle: it plays itself. Defeat every foe to clear the stage!"],
  expHow4: ["이기면 골드 + 다음 단계(적이 더 강해짐). 지면 목숨 -1, 목숨은 3개", "Win: gold and the next, stronger stage. Lose: one of three lives"],
  expTutFirst: ["튜토리얼 먼저 (추천)", "Tutorial first (recommended)"],
  expGoNow: ["바로 출발", "Go now"],
  bestStage: ["최고 기록", "Best"],
  expRanking: ["원정 랭킹", "Expedition"],
  rankedTab: ["랭크", "Ranked"],
  stageCleared: ["돌파!", "cleared!"],
  stageFailed: ["실패", "failed"],
  runOver: ["원정 끝", "Run over"],
  nextStage: ["다음 단계", "Next stage"],
  tryAgain: ["다시 도전", "Try again"],
  enemyPower: ["적 강화", "Enemy power"],
  bestCleared: ["최고 돌파 단계", "Best stage cleared"],
  // Champions and the shop
  champions: ["챔피언", "Champions"],
  shopTitle: ["챔피언 · 상점", "Champions · Shop"],
  buy: ["구매", "Buy"],
  ownedCount: ["보유", "owned"],
  notOwnedWord: ["미보유", "Locked"],
  borrowWord: ["대여", "Loan"],
  borrowNote: ["가진 챔피언이 모두 막혀 이번 판만 아무 챔피언이나 쓸 수 있어요", "All your champions are gone: this match you may pick any"],
  ownOnlyNote: ["보유한 챔피언만 고를 수 있어요 (자물쇠는 상점에서 구매)", "You pick from your own champions (buy the locked ones in the shop)"],
  starterWord: ["기본", "Starter"],
  champUp: ["강화", "Level up"],
  levelUpHint: ["레벨마다 체력·공격력 상승 (PvP 포함)", "Each level raises health and attack (PvP too)"],
  maxWord: ["MAX", "MAX"],
  goldHint: ["원정·대전에서 번 골드로 챔피언을 사고 강화하세요", "Spend gold from expeditions and matches on champions and their levels"],
  goldGained: ["골드", "Gold"],
  // Recorded coaches
  recordTag: ["기록", "Record"],
  recordHint: ["다른 유저가 실제로 둔 밴·픽·작전을 그대로 재현한 코치", "A coach replaying another player's real bans, picks and orders"],
  recordStats: ["내 기록 출전", "My record played"],
  timesWord: ["회", "×"],
  winsWord: ["승", "wins"],
  tutorial: ["튜토리얼", "Tutorial"],
  settings: ["설정", "Settings"],
  soundOn: ["소리 켬", "Sound on"],
  soundOff: ["소리 끔", "Sound off"],
  tagline: ["감독이 되어 챔피언 팀을 꾸리고 원정을 돌파하라", "Coach a team of champions through the expedition"],
  liveNote: ["4인 실시간 2대2 · 빈자리는 봇", "4-player live 2v2 · bots fill empty seats"],
  editName: ["닉네임 변경", "Change name"],
  pickName: ["닉네임을 정해 주세요", "Pick a nickname"],
  credits: ["출처", "Credits"],
  rankPoints: ["랭크 점수", "Rank"],
  bestPlace: ["최고 순위", "Best"],
  connecting: ["서버 연결 중…", "Connecting…"],
  offlineNote: ["오프라인 연습: 랭킹에 반영되지 않습니다", "Offline practice: not ranked"],
  // Lobby
  searching: ["상대를 찾는 중…", "Looking for players…"],
  lobbyFill: ["잠시 후 빈자리는 봇이 채웁니다", "Empty seats will be filled by bots"],
  cancel: ["취소", "Cancel"],
  joined: ["참가 완료", "Joined"],
  emptySeat: ["참가자 대기", "Open seat"],
  you: ["나", "You"],
  startingNow: ["곧 시작합니다", "Starting"],
  phaseShop: ["준비", "Prepare"],
  skill_strike: ["강타", "Smite"],
  skill_cleave: ["휩쓸기", "Cleave"],
  skill_volley: ["일제 사격", "Volley"],
  skill_heal: ["치유의 빛", "Mending Light"],
  skill_shield: ["수호의 방패", "Bulwark"],
  skill_leap: ["그림자 도약", "Shadow Leap"],
  skill_stun: ["기절 일격", "Stunning Blow"],
  skill_rally: ["전군 결집", "Rally"],
  volumeMaster: ["전체 음량", "Master"],
  volumeMusic: ["음악", "Music"],
  volumeSfx: ["효과음", "Effects"],
  tacticTitle: ["이번 세트 작전", "Orders for this set"],
  tactic_none: ["균형", "Balanced"],
  tactic_assault: ["돌격", "Assault"],
  tactic_guard: ["수비", "Guard"],
  tactic_hunt: ["집중", "Hunt"],
  tacticText_none: ["체력·공격 +5%", "+5% health and attack"],
  tacticText_assault: ["공격 +20%, 방어 −15 · 집중에 강함", "+20% attack, −15 armor · beats Hunt"],
  tacticText_guard: ["체력 +20%, 방어 +20, 공격 −10% · 돌격에 강함", "+20% health, +20 armor, −10% attack · beats Assault"],
  tacticText_hunt: ["가장 약한 적부터, 방어 절반 무시 · 수비에 강함", "Weakest enemy first, ignores half its armor · beats Guard"],
  resumed: ["진행 중이던 경기로 돌아왔습니다", "Back in your match"],
  awayFor: ["재접속 대기", "Reconnecting"],
  recommend: ["추천", "Tip"],
  recommendBan: ["추천 밴", "Ban tip"],
  recommendPick: ["추천 픽", "Pick tip"],
  reason_synergy: ["팀 시너지", "Team synergy"],
  reason_front: ["앞줄 필요", "Needs a front line"],
  reason_damage: ["딜러 필요", "Needs damage"],
  reason_support: ["회복 없음", "No healer yet"],
  reason_strong: ["강력함", "Strong"],
  allRoles: ["전체", "All"],
  phaseBan: ["밴", "Ban"],
  phasePick: ["픽", "Pick"],
  teamA: ["블루 팀", "Blue team"],
  teamB: ["레드 팀", "Red team"],
  ourTeam: ["우리 팀", "Our team"],
  theirTeam: ["상대 팀", "Their team"],
  yourBan: ["밴할 챔피언 하나를 고르세요", "Pick one champion to ban"],
  banDone: ["밴 완료 · 다른 감독 대기 중", "Banned · waiting for the others"],
  yourPick: ["당신의 차례! 챔피언을 고르세요", "Your turn! Pick a champion"],
  pickingNow: ["선택 중", "is picking"],
  doBan: ["밴하기", "Ban"],
  doPick: ["선택하기", "Pick"],
  bannedWord: ["밴", "Banned"],
  takenWord: ["선택됨", "Taken"],
  allCost: ["전체", "All"],
  planTitle: ["세트 준비", "Set prep"],
  supply: ["보급품 하나를 골라 챔피언에게 장착하세요", "Pick one supply item and give it to a champion"],
  supplyDone: ["장착 완료", "Equipped"],
  equipTo: ["장착", "Equip"],
  teamSynergy: ["팀 시너지", "Team synergies"],
  setWin: ["세트 승리", "Set won"],
  setLose: ["세트 패배", "Set lost"],
  matchPoint: ["매치 포인트", "Match point"],
  battleSet: ["세트 전투 시작!", "Set fight!"],
  draftStart: ["밴픽 시작", "Draft begins"],
  myChamps: ["내 챔피언", "My champions"],
  coachWord: ["감독", "Coach"],
  surrenderedWord: ["항복", "Surrendered"],
  matchWon: ["매치 승리", "Match won"],
  matchLost: ["매치 패배", "Match lost"],
  lootWord: ["전리품 획득", "Loot"],
  ownedWord: ["보유", "Owned"],
  shopWord: ["상점", "Shop"],
  synergyOn: ["시너지 발동!", "Synergy on!"],
  skillWord: ["스킬", "Skill"],
  phaseBattle: ["전투", "Battle"],
  rankCol: ["순위", "Rank"],
  nameCol: ["닉네임", "Name"],
  myRank: ["내 순위", "My rank"],
  notRanked: ["순위 밖", "Unranked"],
  fewRecords: ["아직 기록이 적습니다. 대전에 참가해 순위에 올라보세요", "Few records yet. Play a match to get on the board"],
  gamesCol: ["판수", "Games"],
  players: ["참가자", "Players"],
  bot: ["봇", "Bot"],
  // Shop
  round: ["라운드", "Round"],
  gold: ["골드", "Gold"],
  level: ["레벨", "Level"],
  buyXp: ["경험치 구매", "Buy XP"],
  reroll: ["새로고침", "Reroll"],
  interest: ["이자", "Interest"],
  nextIncome: ["다음 라운드 수입", "Next round income"],
  lock: ["잠금", "Lock"],
  locked: ["잠김", "Locked"],
  sell: ["판매", "Sell"],
  dropToSell: ["여기에 놓으면 판매", "Drop here to sell"],
  bench: ["대기석", "Bench"],
  front: ["전열", "Front"],
  back: ["후열", "Back"],
  ready: ["준비 완료", "Ready"],
  waiting: ["다른 플레이어 대기 중", "Waiting for others"],
  units: ["출전", "Units"],
  items: ["아이템", "Items"],
  itemHint: ["아이템을 유닛에 끌어다 놓으세요", "Drag an item onto a unit"],
  traits: ["시너지", "Traits"],
  shopHint: ["카드를 칸으로 끌거나 눌러서 고용 · 유닛을 끌어 이동 · 같은 유닛 3개면 합성", "Drag or tap a card to hire · drag units to move · three of a kind merge"],
  hp: ["체력", "HP"],
  attack: ["공격", "ATK"],
  armor: ["방어", "Armor"],
  manaWord: ["마나", "Mana"],
  melee: ["근접", "Melee"],
  ranged: ["원거리", "Ranged"],
  cost: ["비용", "Cost"],
  // Battle
  vs: ["VS", "VS"],
  pve: ["몬스터 습격", "Monster Raid"],
  victory: ["승리", "Victory"],
  defeat: ["패배", "Defeat"],
  damageTaken: ["피해", "Damage"],
  speed: ["배속", "Speed"],
  scout: ["정찰", "Scout"],
  firstBlood: ["퍼스트 블러드!", "First Blood!"],
  killsWord: ["처치", "Kills"],
  doubleKill: ["더블 킬!", "Double Kill!"],
  tripleKill: ["트리플 킬!", "Triple Kill!"],
  rampage: ["학살!", "Rampage!"],
  ace: ["전멸!", "Ace!"],
  mvp: ["MVP", "MVP"],
  damageDealt: ["피해량", "Damage"],
  pickTitle: ["시작 유닛 드래프트", "Opening Draft"],
  pickHint: ["함께 원정을 시작할 유닛 하나를 고르세요", "Pick one unit to start your run with"],
  top3: ["명예의 전당", "Hall of Fame"],
  levelUp: ["레벨 업!", "Level up!"],
  winStreak: ["연승", "W"],
  loseStreak: ["연패", "L"],
  fieldMore: ["출전 인원", "Units on board"],
  starUp: ["합성!", "Merged!"],
  shopPhase: ["정비 시간", "Shopping time"],
  battleStart: ["전투 시작!", "Fight!"],
  raidStart: ["몬스터 습격!", "Monster raid!"],
  backToMine: ["내 보드", "My board"],
  // End
  place: ["순위", "Place"],
  eliminated: ["탈락", "Eliminated"],
  champion: ["최후의 1인", "Champion"],
  rankChange: ["랭크 점수", "Rank"],
  backToTitle: ["돌아가기", "Back"],
  // Common
  close: ["닫기", "Close"],
  next: ["다음", "Next"],
  skip: ["건너뛰기", "Skip"],
  done: ["완료", "Done"],
  nickname: ["닉네임", "Nickname"],
  nicknameHint: ["2~12자, 한글·영문·숫자", "2-12 letters or digits"],
  save: ["저장", "Save"],
  language: ["언어", "Language"],
  quit: ["항복", "Surrender"],
  quitConfirm: ["항복하면 팀 결과와 관계없이 이번 판은 패배로 기록돼요", "Surrendering counts this match as a loss for you, whatever your team does"],
  keepPlaying: ["계속하기", "Keep playing"],
  seasonRanking: ["시즌 랭킹", "Season Ranking"],
  noRecords: ["아직 기록이 없습니다", "No records yet"],
  loading: ["불러오는 중…", "Loading…"],
  failed: ["불러오지 못했습니다", "Could not load"],
  // Economy: crystals, shards, stars, chests, ads, VX Shop
  crystalsWord: ["크리스탈", "Crystals"],
  shardsWord: ["조각", "Shards"],
  awaken: ["각성", "Awaken"],
  awakenHint: ["별마다 체력·공격력과 스킬 위력 상승 (PvP 포함)", "Each star raises health, attack and skill power (PvP too)"],
  unlockProgress: ["해금", "Unlock"],
  targetSet: ["조각 목표", "Shard target"],
  targetOn: ["목표", "Target"],
  targetHint: ["상자 조각의 70%가 목표 챔피언에게 갑니다", "70% of chest shards go to your target champion"],
  storeTitle: ["상점", "Store"],
  storeOpen: ["상점", "Store"],
  chestFree: ["무료 상자", "Free chest"],
  chestNormal: ["일반 상자", "Chest"],
  chestPremium: ["고급 상자", "Grand chest"],
  chestBundle: ["고급 상자 10+1", "Grand chest 10+1"],
  chestOpen: ["열기", "Open"],
  chestNext: ["다음 상자까지", "Next chest in"],
  chestReady: ["열 수 있음", "Ready"],
  chestGot: ["획득", "You got"],
  unlockedWord: ["새 챔피언 해금!", "New champion unlocked!"],
  oddsTitle: ["확률 정보", "Odds"],
  oddsGold: ["골드", "Gold"],
  oddsShards: ["챔피언 조각", "Champion shards"],
  oddsTarget: ["목표 챔피언에게 가는 조각 비율", "Share of shards to your target champion"],
  oddsRandom: ["무작위 챔피언 1명에게 가는 조각 비율 (목표가 없으면 전부)", "Share to one random champion (all of it with no target)"],
  oddsUnlock: ["미보유 챔피언 즉시 해금 (상자 1개당)", "Unlock a champion you do not own (per chest)"],
  oddsPity: ["해금이 없으면 이 횟수째 상자에서 확정", "Guaranteed by this chest if none before"],
  oddsPityNow: ["현재 누적", "Count so far"],
  oddsAlways: ["항상", "Always"],
  adWatch: ["광고 보기", "Watch ad"],
  adGold2x: ["광고 보고 골드 2배", "Watch an ad: double gold"],
  adChestSkip: ["광고 보고 바로 받기", "Watch an ad: get it now"],
  adExpLife: ["광고 보고 목숨 +1", "Watch an ad: +1 life"],
  adLeft: ["오늘 남은 횟수", "Left today"],
  adDone: ["광고 보상 받음", "Ad reward received"],
  adSkipped: ["광고를 끝까지 봐야 보상을 받아요", "Watch to the end for the reward"],
  adBusy: ["광고를 불러오는 중입니다", "An ad is already showing"],
  vxTitle: ["크리스탈 충전", "Get crystals"],
  vxPrice: ["VX", "VX"],
  vxUnavailable: ["지금은 살 수 없습니다", "Not available now"],
  productCrystalS: ["크리스탈 100", "100 Crystals"],
  productCrystalM: ["크리스탈 500", "500 Crystals"],
  productCrystalL: ["크리스탈 1000", "1000 Crystals"],
  productFirstPack: ["첫 구매 패키지: 크리스탈 300 + 고급 상자 3", "First pack: 300 Crystals + 3 Grand chests"],
  firstPackDone: ["구매 완료", "Bought"],
  offlineStore: ["오프라인: 광고와 결제는 온라인에서만", "Offline: ads and purchases are online only"],
  dailyOpen: ["일일", "Daily"],
  dailyTitle: ["일일 보상", "Daily rewards"],
  dailyHint: ["출석과 미션은 매일 한국 시간 자정에 새로 시작합니다", "Attendance and missions reset at midnight, Korea time"],
  attendTitle: ["출석", "Attendance"],
  attendDay: ["{n}일차", "Day {n}"],
  attendClaim: ["오늘 출석 받기", "Claim today's reward"],
  attendDone: ["내일 또 오세요", "Come back tomorrow"],
  missionTitle: ["오늘의 미션", "Today's missions"],
  missionRankedPlay: ["PvP 대전 2판 하기", "Play 2 PvP matches"],
  missionRankedWin: ["PvP 대전 1승", "Win a PvP match"],
  missionExpClear: ["원정 스테이지 3개 돌파", "Clear 3 expedition stages"],
  missionPlayAny: ["아무 경기 3판 하기", "Play any 3 matches"],
  missionChestOpen: ["상자 2개 열기", "Open 2 chests"],
  missionGrow: ["챔피언 강화 또는 각성 1번", "Level up or awaken a champion"],
  missionClaim: ["받기", "Claim"],
  missionClaimedLabel: ["완료", "Done"],
  missionReroll: ["광고 보고 다른 미션으로 바꾸기 (하루 1번)", "Watch an ad to swap this mission (once a day)"],
  // Sentences around a number: the number moves with the language.
  setN: ["{n}세트", "Set {n}"],
  stageN: ["{n}단계", "Stage {n}"],
  botsInN: ["{n}초 뒤 빈자리는 봇이 채웁니다", "{n}s until bots fill empty seats"],
  logo: ["크로니클 매니저", "CHRONICLES MANAGER"],
} satisfies Record<string, Pair>);

export type TextKey = keyof typeof TEXT;

export function t(key: TextKey, vars?: Record<string, string | number>): string {
  return say(`text.${key}`, vars);
}

// "1세트" / "Set 1".
export function setLabel(n: number): string {
  return t("setN", { n });
}

// "3단계" / "Stage 3".
export function stageLabel(n: number): string {
  return t("stageN", { n });
}

// Rule errors arrive as codes (from the client rules or the server) and are put into words here.
const ERRORS: Record<string, Pair> = register("error", {
  noGold: ["골드가 부족합니다", "Not enough gold"],
  notOwned: ["보유하지 않은 챔피언입니다", "You do not own that champion"],
  notTheirs: ["상대 팀이 보유하지 않은 챔피언입니다", "The enemy team does not own that champion"],
  alreadyOwned: ["이미 보유한 챔피언입니다", "You already own that champion"],
  notNow: ["지금은 할 수 없습니다", "Not now"],
  notYourTurn: ["내 차례가 아닙니다", "Not your turn"],
  alreadyBanned: ["이미 밴했습니다", "You already banned"],
  taken: ["이미 밴되거나 뽑힌 챔피언입니다", "That champion is already banned or picked"],
  itemsFull: ["아이템 칸이 가득 찼습니다", "That champion's item slots are full"],
  eliminated: ["이 대전에서 빠졌습니다", "You are out of this match"],
  full: ["자리가 꽉 찼습니다", "The match is full"],
  over: ["끝난 대전입니다", "That match is over"],
  emptySlot: ["빈 칸입니다", "That slot is empty"],
  noRoom: ["빈자리가 없습니다", "No free seat"],
  boardFull: ["출전 인원이 가득 찼습니다 (레벨을 올리세요)", "Board is full (level up for more)"],
  badPlace: ["잘못된 위치입니다", "Invalid position"],
  noUnit: ["유닛이 없습니다", "No unit there"],
  maxLevel: ["최대 레벨입니다", "Already at max level"],
  noShards: ["조각이 부족합니다", "Not enough shards"],
  maxStars: ["최대 각성입니다", "Already fully awakened"],
  noCrystals: ["크리스탈이 부족합니다", "Not enough crystals"],
  noChest: ["열 수 있는 무료 상자가 없습니다", "No free chest ready"],
  chestFull: ["무료 상자가 이미 가득합니다", "Free chests are already full"],
  adUsed: ["이미 받은 광고 보상입니다", "That ad reward was already given"],
  adLimit: ["오늘 광고 보상을 모두 받았습니다", "No more ad rewards today"],
  adNotVerified: ["광고 시청을 확인하지 못했습니다", "The ad could not be confirmed"],
  missionNotDone: ["아직 미션을 끝내지 않았습니다", "That mission is not done yet"],
  missionClaimed: ["이미 받은 미션 보상입니다", "That mission reward was already claimed"],
  attendanceTaken: ["오늘 출석 보상은 이미 받았습니다", "Today's attendance reward was already claimed"],
  offline: ["온라인에서만 됩니다", "Online only"],
  noItem: ["아이템이 없습니다", "No such item"],
  itemFull: ["아이템은 3개까지 장착합니다", "A unit holds at most 3 items"],
  notShopPhase: ["지금은 정비 시간이 아닙니다", "Not the shopping phase"],
  notInMatch: ["진행 중인 대전이 아닙니다", "You are not in a match"],
  badAction: ["알 수 없는 행동입니다", "Unknown action"],
  badName: ["닉네임은 2~12자 한글·영문·숫자만 됩니다", "Use 2-12 letters or digits"],
  nameTaken: ["이미 쓰는 닉네임입니다", "That name is taken"],
  nameBlocked: ["쓸 수 없는 닉네임입니다", "That name is not allowed"],
  needUnits: ["출전시킬 유닛을 배치하세요", "Place at least one unit"],
  server: ["서버 응답이 없습니다", "The server did not answer"],
});

export function errorText(code: string): string {
  return ERRORS[code] ? say(`error.${code}`) : code;
}

register("trait", {
  boar: ["멧돼지", "Boar"],
  fox: ["여우", "Fox"],
  lizard: ["도마뱀", "Lizard"],
  ogre: ["오우거", "Ogre"],
  ghost: ["유령기사", "Ghost"],
  jelly: ["젤리정령", "Jelly"],
  scarecrow: ["허수아비", "Scarecrow"],
  hero: ["영웅", "Hero"],
  warrior: ["전사", "Warrior"],
  guardian: ["수호자", "Guardian"],
  ranger: ["궁수", "Ranger"],
  mage: ["마법사", "Mage"],
  assassin: ["암살자", "Assassin"],
  mystic: ["치유사", "Mystic"],
});

// Season tiers by rank points.
const TIERS: [number, string, string][] = [
  [1400, "master", "#ff7ad9"],
  [1250, "diamond", "#7ae0ff"],
  [1150, "platinum", "#6affc0"],
  [1050, "gold", "#ffd84a"],
  [950, "silver", "#d0d8e0"],
  [0, "bronze", "#d08a4a"],
];
register("tier", {
  master: ["마스터", "Master"],
  diamond: ["다이아몬드", "Diamond"],
  platinum: ["플래티넘", "Platinum"],
  gold: ["골드", "Gold"],
  silver: ["실버", "Silver"],
  bronze: ["브론즈", "Bronze"],
});

export function tierOf(rating: number): { name: string; color: string } {
  const tier = TIERS.find(([min]) => rating >= min) ?? TIERS[TIERS.length - 1];
  return { name: say(`tier.${tier[1]}`), color: tier[2] };
}

export function traitName(trait: string): string {
  return sayOr(`trait.${trait}`, trait);
}

// Trait effects by step, matched with TRAIT_STEPS and the numbers in battle.ts.
register("traitEffect", {
  boar: ["멧돼지 최대 체력 +30%", "Boars +30% max HP"],
  fox: ["여우 치명타 확률 +30%", "Foxes +30% crit chance"],
  lizard: ["도마뱀 공격 속도 +35%", "Lizards +35% attack speed"],
  ogre: ["오우거 공격력 +30%", "Ogres +30% attack damage"],
  ghost: ["유령기사 흡혈 25%", "Ghosts heal 25% of damage dealt"],
  jelly: ["젤리정령 마나 획득 +60% / +100%", "Jellies gain 60% / 100% more mana"],
  scarecrow: ["허수아비 전투 시작 시 보호막 (최대 체력 30%)", "Scarecrows start with a 30% max HP shield"],
  hero: ["영웅마다 아군 전체 공격력 +5% / +10% / +15%", "Each hero gives all allies +5% / 10% / 15% damage"],
  warrior: ["전사 공격 시 추가 피해 +25% / +45%", "Warriors deal 25% / 45% more damage"],
  guardian: ["아군 전체 방어 +20 / +50", "All allies +20 / 50 armor"],
  ranger: ["궁수 공격 속도 +25% / +60%", "Rangers +25% / 60% attack speed"],
  mage: ["마법사 스킬 위력 +40% / +90%", "Mages +40% / 90% skill power"],
  assassin: ["암살자 전투 시작 시 적 후열로 도약, 치명타 피해 +30% / +70%", "Assassins leap to the enemy back line; +30% / 70% crit damage"],
  mystic: ["아군 전체 초당 최대 체력 2.5% 회복", "All allies regenerate 2.5% max HP per second"],
});

export function traitEffect(trait: string): string {
  return sayOr(`traitEffect.${trait}`, "");
}

register("skill", {
  strike: ["대상에게 공격력 {p}% 강타", "Strikes the target for {p}% damage"],
  cleave: ["대상 주변 적 모두에게 공격력 {p}% 피해", "Hits all enemies around the target for {p}%"],
  volley: ["무작위 적에게 공격력 {p}% 투사체 {shots}발", "Fires {shots} bolts at random enemies for {p}% each"],
  heal: ["체력이 가장 낮은 아군을 공격력 {p}% 회복", "Heals the weakest ally for {p}% of attack"],
  shield: ["최대 체력 {percent}% 보호막", "Shields self for {percent}% max HP"],
  leap: ["가장 먼 적에게 도약해 공격력 {p}% 피해", "Leaps to the farthest enemy for {p}%"],
  stun: ["공격력 {p}% 피해 + {sec}초 기절", "{p}% damage and stuns for {sec}s"],
  rally: ["아군 전체 공격력 +{percent}% ({sec}초)", "All allies +{percent}% attack for {sec}s"],
});

export function skillText(skill: { kind: string; power?: number; radius?: number; shots?: number; percent?: number; ticks?: number }): string {
  if (!SOURCE[`skill.${skill.kind}`]) return "";
  return say(`skill.${skill.kind}`, { p: skill.power ?? 0, shots: skill.shots ?? 0, percent: skill.percent ?? 0, sec: ((skill.ticks ?? 0) / 20).toFixed(1) });
}

const ITEM_NAMES: Record<string, Pair> = register("item", {
  sword: ["철검", "Iron Sword"],
  bow: ["질풍의 반지", "Gale Ring"],
  rod: ["마력의 반지", "Ring of Power"],
  tear: ["여신의 눈물", "Goddess Tear"],
  vest: ["사슬 갑옷", "Chain Vest"],
  belt: ["거인의 허리띠", "Giant's Belt"],
});

export function itemName(id: string): string {
  return ITEM_NAMES[id] || COMBINED_NAMES[id] ? say(`item.${id}`) : id;
}

const COMBINED_NAMES: Record<string, Pair> = register("item", {
  "sword+sword": ["오딘의 대검", "Odin's Greatsword"],
  "bow+sword": ["광전사의 도끼", "Berserker Axe"],
  "rod+sword": ["피의 룬검", "Blood Runeblade"],
  "sword+tear": ["쇼진의 창", "Spear of Focus"],
  "sword+vest": ["발할라의 가호", "Valhalla's Grace"],
  "belt+sword": ["거인 학살자", "Giant Slayer"],
  "bow+bow": ["폭풍 활", "Storm Bow"],
  "bow+rod": ["번개 홀", "Thunder Scepter"],
  "bow+tear": ["룬 화살통", "Rune Quiver"],
  "bow+vest": ["가시 갑옷", "Thorn Mail"],
  "belt+bow": ["트롤 피", "Troll Blood"],
  "rod+rod": ["세계수 지팡이", "Yggdrasil Staff"],
  "rod+tear": ["대마법사의 모자", "Archmage Hat"],
  "rod+vest": ["서리 보주", "Frost Orb"],
  "belt+rod": ["모르건의 불꽃", "Morgen's Flame"],
  "tear+tear": ["마나의 샘", "Mana Spring"],
  "tear+vest": ["수호 부적", "Ward Charm"],
  "belt+tear": ["구원의 성배", "Grail of Mending"],
  "vest+vest": ["드워프 판금", "Dwarven Plate"],
  "belt+vest": ["요툰의 심장", "Jotun Heart"],
  "belt+belt": ["거인의 맹세", "Giant's Oath"],
});

register("stat", STAT_TEXT);
register("special", SPECIAL_TEXT);
