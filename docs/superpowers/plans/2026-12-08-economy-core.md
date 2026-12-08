# 경제 코어 (1단계) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 크리스탈·챔피언 조각·레벨 10·각성 ★3·상자(확률 공개)·리워드 광고 3종·VXShop 크리스탈 팩과 첫 결제 패키지를 넣는다.

**Architecture:** 숫자와 순수 계산은 새 `src/game/rules/economy.ts`, 계정 변경은 `AccountService`(`service.ts`)에 메서드 추가, 전투 반영은 `match.ts`/`battle.ts`. 서버(`server/src/server.ts`)와 오프라인(`src/net/client.ts`)은 얇은 래퍼. Verse8 SDK 호출은 `src/net/ads.ts`, `src/net/vxshop.ts` 두 파일에만.

**Tech Stack:** Vite + React + TypeScript, Canvas 2D, vitest, Agent8 gameserver, `@verse8/ads`, `@verse8/platform`.

**Spec:** `docs/superpowers/specs/2026-12-08-monetization-volume-design.md`

**범위 밖 (설계 문서상 다음 단계):** 미션 새로 뽑기 광고(미션은 2단계), 출석, 시즌 패스, 레이드, 스킨.

## Global Constraints

- `src/game/rules/` 코드: 시드 난수(`rng.ts`)만, `Math.random`·`Math.sin/cos`·DOM 금지, 인라인 IIFE·spread 안 `as` 금지.
- 모든 계정 변경은 `this.store.lock(\`player:${account}\`, …)` 안에서. 서버 메서드 계정은 `$sender.account`만. 클라이언트용 함수명에 `$` 금지.
- 중복 방지 id 목록은 `.slice(-50)`.
- 실패는 `RuleError("<code>")`로 던지고, 코드마다 `i18n.ts`에 KO/EN 문구.
- 모든 화면 문구는 `i18n.ts` (KO/EN).
- 오프라인(`OfflineAccounts`)에서는 광고·VXShop 버튼을 숨긴다. 상자·성장은 오프라인에서도 동작.
- `public/`에 새 그림은 새 파일명.
- 커밋은 `verse8_checkpoint`(raw `git commit` 금지, `--no-verify` 금지). 푸시·배포는 사용자 확인 후에만.
- 각 Task 끝 검증: `npx tsc --noEmit`, `npx vitest run`. 서버 파일을 건드린 Task는 추가로 `npm --prefix server test`, `npm --prefix server run typecheck`.

## Review Focus

1. KST 자정을 넘는 순간의 광고 하루 한도: 23:59에 한도를 다 쓴 계정이 00:00에 다시 받을 수 있어야 하고, 그 전엔 못 받아야 한다. (Task 5 테스트)
2. 같은 `purchaseId`가 두 번 와도(플랫폼 재시도) 크리스탈은 한 번만. 모르는 상품 id는 지급 없이 기록만. (Task 6 테스트)
3. 조각 30개로 해금된 챔피언이 이미 산 챔피언이면 해금이 중복되지 않고 조각만 남는다. (Task 3 테스트)
4. 오래된 계정 데이터(필드 없음, 문자열·음수 등 잘못된 값)에서 `profileOf`가 깨지지 않고 0/빈 값으로 읽는다. (Task 3 테스트)
5. 성장한 기록 코치(`Ghost`)가 빈자리를 채울 때 레벨 6~10·각성이 그대로 적용된다. (Task 2 테스트)

---

### Task 0: Verse8 연결과 SDK 확인

**Files:**
- Modify: `package.json` (의존성 추가)
- Create: `docs/VERSE8_SDK_NOTES.md`

- [ ] **Step 1:** `verse8_attach({projectDir})` 실행(사용자 승인 받음) 후 `verse8_bootstrap`이 `ready`인지 확인. attach가 CLAUDE.md를 바꾸면 기존 프로젝트 규칙이 남아 있는지 diff로 확인하고, 지워졌으면 되살린다.
- [ ] **Step 2:** https://docs.verse8.io/ko/docs 의 광고·VXShop 문서를 읽고 `docs/VERSE8_SDK_NOTES.md`에 적는다: 패키지 이름·버전, `showRewarded` 결과 타입(`status` 값 목록, `requestId` 유무), requestId 서버 검증 API 유무, `$onItemPurchased`의 인자(계정·상품 id·purchaseId·수량 필드 이름), 클라이언트 `init/getItem/buyItem/refresh/onClose/subscribe` 시그니처.
- [ ] **Step 3:** 문서에 있는 패키지를 `npm install`. `npx vite build`가 통과하는지 확인 (`rollup` override 유지).
- [ ] **Step 4:** `verse8_checkpoint` "chore: attach verse8 tooling, add ads/vxshop sdk"

### Task 1: economy.ts — 숫자와 순수 계산

**Files:**
- Create: `src/game/rules/economy.ts`
- Test: `tests/economy.test.ts`

**Interfaces:**
- Produces:
  - `LEVEL_MAX = 10`, `LEVEL_STEP_LOW = 0.06` (2~5), `LEVEL_STEP_HIGH = 0.03` (6~10)
  - `levelLift(level: number): number` — 1→1, 5→1.24, 10→1.39 (범위 밖은 1~10으로 자름)
  - `levelCost(level: number): { gold: number; shards: number }` — 다음 레벨 비용. 1~4: gold [100,200,300,400], shards 0. 5~9: gold [600,800,1000,1300,1600], shards [5,10,15,20,30]. 10: `{gold:0, shards:0}`.
  - `STAR_MAX = 3`, `STAR_COST = [20, 40, 80]`, `STAR_STAT = 0.04`, `STAR_SKILL = 0.10`
  - `starLift(stars) = 1 + 0.04*stars`, `starSkill(stars) = 1 + 0.10*stars`
  - `UNLOCK_SHARDS = 30`
  - `type ChestKind = "free" | "normal" | "premium"`
  - `CHESTS: Record<ChestKind, { gold: [number, number]; shards: [number, number]; price: { gold?: number; crystals?: number } }>` — free: gold [30,60], shards [3,5]; normal: gold [100,200], shards [6,10], price gold 500; premium: gold [0,0], shards [20,30], price crystals 100. (gold 범위 free·normal은 내 결정 ⚠)
  - `PREMIUM_UNLOCK_CHANCE = 0.05`, `PREMIUM_PITY = 30`, `PREMIUM_BUNDLE = { count: 11, crystals: 1000 }`
  - `TARGET_SHARE = 0.7`
  - `interface ChestRoll { gold: number; shards: Record<string, number>; unlocked?: string }`
  - `rollChest(kind: ChestKind, seed: number, target: string, notOwned: string[], pity: number): { roll: ChestRoll; pity: number }`
  - `FREE_CHEST_MS = 4 * 3600_000`, `FREE_CHEST_CAP = 2`
  - `freeChests(bank: number, from: number, now: number): { ready: number; nextAt: number }`
  - `takeFreeChest(bank, from, now): { bank: number; from: number }` (ready가 0이면 `RuleError("noChest")`)
  - `addFreeChest(bank, from, now): { bank: number; from: number }` (광고 건너뛰기; 이미 cap이면 `RuleError("chestFull")`)
  - `kstDay(now: number): number` = `Math.floor((now + 9 * 3600_000) / 86400_000)`
  - `type AdKind = "gold2x" | "chestSkip" | "expLife"`, `AD_DAILY: Record<AdKind, number> = { gold2x: 10, chestSkip: 4, expLife: 3 }`
  - `type ProductId = "crystal_s" | "crystal_m" | "crystal_l" | "first_pack"`, `PRODUCTS: Record<ProductId, { crystals: number; premiumChests?: number; once?: true }>` — 100 / 550 / 1200 / first_pack: crystals 300, premiumChests 3, once
  - `chestOdds(kind: ChestKind): { label: string; chance: number }[]` — 확률 공개 화면용, `CHESTS`·상수에서 계산

`rollChest` 규칙 (테스트가 못 정하는 부분):
- `Rng(seed)`로 gold, 조각 수 N을 범위 안 정수로.
- target이 있으면 target에 `Math.round(N * 0.7)`, 나머지는 `CHAMPIONS` 중 무작위 하나(target이 뽑혀도 그대로 더함). target이 ""이면 N 전부 무작위 하나.
- premium만: `pity + 1 >= PREMIUM_PITY`이거나 `rng.next() < 0.05`이고 `notOwned`가 비어 있지 않으면 `unlocked = notOwned[rng.int(len)]`, 반환 pity 0. 아니면 pity+1. notOwned가 비면 pity는 그대로.

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/economy.test.ts`:
  - `levelLift(1)=1`, `levelLift(5)≈1.24`, `levelLift(10)≈1.39`, `levelLift(11)≈1.39`
  - `levelCost(4)` = `{gold:400,shards:0}`, `levelCost(5)` = `{gold:600,shards:5}`, `levelCost(9)` = `{gold:1600,shards:30}`, `levelCost(10)` = `{gold:0,shards:0}`
  - `rollChest` 같은 seed → 같은 결과; free 결과 gold∈[30,60], 조각 합∈[3,5]; target "ogre_bomber"로 1000 seed 돌려 target 몫 비율이 0.7±0.05
  - premium pity 29에서 notOwned 있으면 `unlocked` 정의, pity 0; notOwned 빈 배열이면 unlocked 없음
  - `freeChests(1, 0, 0).ready = 1`; `freeChests(1, 0, 4h).ready = 2`; `freeChests(1, 0, 12h).ready = 2`; cap일 때 `take` 후 `from = now`
  - `kstDay(Date.UTC(2026,0,1,14,59)) !== kstDay(Date.UTC(2026,0,1,15,0))` (KST 자정 = UTC 15:00)
  - `chestOdds("premium")`의 chance 합이 1이 아니어도 되지만 각 항목 0~1, "미보유 챔피언 해금" 0.05 포함
- [ ] **Step 2:** `npx vitest run tests/economy.test.ts` → FAIL (모듈 없음)
- [ ] **Step 3:** `economy.ts` 구현 (위 시그니처)
- [ ] **Step 4:** `npx vitest run tests/economy.test.ts` → PASS
- [ ] **Step 5:** `verse8_checkpoint` "feat(economy): numbers and seeded chest rolls"

### Task 2: 전투에 레벨 10과 각성 반영

**Files:**
- Modify: `src/game/rules/battle.ts:8-18` (Piece), `:227` (fighter `power`)
- Modify: `src/game/rules/match.ts:69-78` (CHAMP_LEVEL_MAX, champLevel), `:104-160` (PlayerState, Ghost), `:308-330` (join, cleanLevels), `:381-410` (champPiece, lineUp, teamBoard), `:595-598` (기록 코치 seat)
- Modify: `tests/content.test.ts:237-258` (레벨 상한·배율 기대값 갱신)
- Test: `tests/content.test.ts`

**Interfaces:**
- Consumes: `LEVEL_MAX`, `levelLift`, `STAR_MAX`, `starLift`, `starSkill` (Task 1)
- Produces:
  - `Piece.skill?: number` — 스킬 위력 배율, fighter `power`에 곱함
  - `CHAMP_LEVEL_MAX` = `LEVEL_MAX` 재수출(기존 import 유지). `CHAMP_LEVEL_STEP` 삭제하고 사용처는 `levelLift`로.
  - `PlayerState.stars?: Record<string, number>`, `Ghost.stars?: Record<string, number>`
  - `cleanStars(stars: unknown): Record<string, number> | undefined` (1~3만)
  - `champStars(p: PlayerState, id: string): number` (빌린 챔피언 0)
  - `join(m, id, name, own?, levels?, stars?)`
  - `champPiece(id, items, tactic, power, level, stars = 0)` — boost에 `levelLift(level) * starLift(stars)`, `skill: starSkill(stars)`
  - `lineUp` 항목에 `stars?: number`

- [ ] **Step 1: 실패하는 테스트 작성**
  - `champPiece("ogre_bomber", [], "none", 1, 10, 3).boost / champPiece(…, 1, 1, 0).boost ≈ 1.39 * 1.12` (소수 2자리)
  - `champPiece(…,10,3).skill ≈ 1.3`
  - 빌린 챔피언(own에 없음)은 `champStars`=0, `champLevel`=1
  - `join(m, "ann", "Ann", own, {ogre_bomber: 8}, {ogre_bomber: 2})` 후 `teamBoard`의 해당 piece boost가 Lv8 ★2 값
  - Review Focus 5: `stars`·`levels`(8)가 든 기록 행을 `ghostOf`로 읽어 빈자리에 앉힌 경기의 piece boost가 Lv8 ★2 값
  - `cleanStars({ogre_bomber: 5, nope: 2, ogre_chief: 0})` → `{ogre_bomber: 3}`
- [ ] **Step 2:** `npx vitest run tests/content.test.ts` → 새 테스트 FAIL
- [ ] **Step 3:** 구현. 기록 코치 seat(`match.ts:595`)에서 `rec.stars`도 `cleanStars`로 적용. `service.ts`의 `recordOf`에 stars(1 이상만), `ghostOf`에 `cleanStars(row.stars)` 추가.
- [ ] **Step 4:** `npx vitest run` 전체 PASS, `npm --prefix server test` PASS (샌드박스 파싱)
- [ ] **Step 5:** `verse8_checkpoint` "feat(battle): levels to 10 and champion stars"

### Task 3: 계정 — 크리스탈, 조각, 레벨업, 각성, 목표 챔피언

**Files:**
- Modify: `src/game/rules/service.ts` (Profile, profileOf, upgrade, 새 메서드)
- Modify: `tests/content.test.ts:197-260` (레벨업 테스트를 새 비용에 맞게)
- Test: `tests/service.test.ts`

**Interfaces:**
- Consumes: Task 1 상수·`levelCost`, Task 2 `cleanStars`
- Produces:
  - `Profile`에 추가: `crystals: number`, `shards: Record<string, number>`, `stars: Record<string, number>`, `shardTarget: string`, `freeChest: { ready: number; nextAt: number }`, `pity: number`, `firstPack: boolean`, `adsLeft: Record<AdKind, number>`
  - 저장 필드: `crystals`, `shards`, `stars`, `shardTarget`, `freeBank`, `freeFrom`, `pity`, `firstPack`, `adDay`, `adCounts`, `adRequestIds`, `vxPurchaseIds`, `expRun`, `expLostAt`, `expAdRun`
  - `profileOf(account, u, record: Row | null | undefined, now: number)` — 호출하는 곳(서비스·server.ts)이 현재 시각을 넘긴다. 무료 상자는 `freeChests(u.freeBank ?? 1, u.freeFrom ?? 0, now)` (새 계정은 1개 준비, 4시간 뒤 2개).
  - `upgrade(account, id)` — `levelCost`의 gold와 shards를 모두 차감, 상한 `LEVEL_MAX`. 조각 부족 `RuleError("noShards")`.
  - `awaken(account, id): Promise<Profile>` — 보유 챔피언만(`notOwned`), ★3이면 `maxStars`, 조각 `STAR_COST[stars]` 차감.
  - `setShardTarget(account, id: unknown): Promise<Profile>` — 챔피언 id 또는 "" (그 외 `badAction`).
  - 내부 헬퍼 `grantShards(u, patch, shards: Record<string, number>)` — 더한 뒤 미보유 챔피언 조각이 `UNLOCK_SHARDS` 이상이면 30 차감하고 `bought`에 추가(자동 해금). 이미 보유면 조각만 남김.

- [ ] **Step 1: 실패하는 테스트 작성** (`tests/service.test.ts`, `MemoryStore`)
  - 레벨 5 챔피언, gold 600·shards 4 → `noShards`; shards 5 → 레벨 6, gold 0, shards 0
  - 레벨 10에서 `upgrade` → `maxLevel`
  - `awaken`: shards 20 → ★1, 조각 0; ★3에서 `maxStars`; 미보유 → `notOwned`
  - `setShardTarget("ann", "nope")` → `badAction`; `"valkyrie"` → profile.shardTarget = "valkyrie"
  - Review Focus 3: 미보유 챔피언 조각 25 + 10 받으면 bought에 추가, 조각 5 남음; 보유 챔피언 조각 35는 그대로 35
  - Review Focus 4: `store.setUser("old", { crystals: "x", shards: [1], stars: {ogre_bomber: -2}, pity: -5 })` → profile crystals 0, shards {}, stars {}, pity 0
- [ ] **Step 2:** `npx vitest run tests/service.test.ts` → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** `npx vitest run` PASS
- [ ] **Step 5:** `verse8_checkpoint` "feat(accounts): crystals, shards, levels to 10, stars"

### Task 4: 상자 열기

**Files:**
- Modify: `src/game/rules/service.ts`
- Test: `tests/service.test.ts`

**Interfaces:**
- Consumes: `rollChest`, `takeFreeChest`, `CHESTS`, `PREMIUM_BUNDLE`, `grantShards` (Task 1, 3)
- Produces:
  - `openChest(account: string, kind: unknown, bundle: unknown, seed: number): Promise<{ profile: Profile; rolls: ChestRoll[] }>`
    - `kind` free: 무료 상자 1개 소모. normal: gold 500. premium: `bundle === true`면 crystals 1000에 11번, 아니면 100에 1번.
    - 굴림 i번째 seed는 `hash(seed, i)` (`rng.ts`). 굴릴 때마다 notOwned·pity 갱신(해금된 챔피언은 다음 굴림의 notOwned에서 빠짐).
    - 부족 시 `noGold` / `noCrystals` / `noChest`. 잘못된 kind `badAction`.
  - `grantChests(u, patch, kind, count, seed)` 내부 헬퍼 (Task 6 첫 결제 패키지가 재사용)

- [ ] **Step 1: 실패하는 테스트**
  - crystals 1000, premium bundle → rolls 11개, crystals 0
  - crystals 99 → `noCrystals`, 아무것도 안 바뀜
  - 같은 seed 두 계정 → 같은 rolls
  - pity 29인 계정 premium 1회 → `rolls[0].unlocked` 정의, 그 챔피언이 profile.owned에 있음, pity 0
  - 무료 상자 ready 0 → `noChest`
- [ ] **Step 2:** FAIL 확인 → **Step 3:** 구현 → **Step 4:** `npx vitest run` PASS
- [ ] **Step 5:** `verse8_checkpoint` "feat(accounts): chests with pity"

### Task 5: 광고 보상 (서버 규칙)

**Files:**
- Modify: `src/game/rules/service.ts` (`claimAd`, settle의 원정 부분, `startExpedition`)
- Test: `tests/service.test.ts`

**Interfaces:**
- Consumes: `AD_DAILY`, `kstDay`, `addFreeChest` (Task 1)
- Produces:
  - `claimAd(account: string, kind: unknown, ref: unknown, requestId: unknown): Promise<Profile>`
    - requestId: 1~128자 문자열, `adRequestIds`에 있으면 `adUsed`. 기록 `.slice(-50)`.
    - 하루 한도: `adDay !== kstDay(now)`면 `adCounts` 초기화. 한도 초과 `adLimit`.
    - `gold2x`: `ref === u.lastMatch`, `lastResult.gold > 0`, `lastResult.adDoubled` 아님 → gold += lastResult.gold, `lastResult.adDoubled = true`. 아니면 `badAction`.
    - `chestSkip`: `addFreeChest`.
    - `expLife`: 현재 런 id(`expRun`)에서 `expAdRun !== expRun`일 때만. 런 진행 중(stage>0)이면 lives+1; 끝난 런(stage 0, `expLostAt > 0`)이면 stage = expLostAt, lives = 1. 그 외 `badAction`. 기록 `expAdRun = expRun`.
  - `startExpedition`이 새 런을 시작할 때 `expRun += 1`, `expLostAt = 0`.
  - `settleOne` 원정 패배로 lives 0이 될 때 `expLostAt = stage`.
  - `MatchResult.adDoubled?: boolean`

- [ ] **Step 1: 실패하는 테스트**
  - gold2x: 경기 정산 뒤 claim → gold 두 배; 같은 경기 두 번째(다른 requestId) → `badAction`; 다른 matchId → `badAction`; 같은 requestId → `adUsed`
  - Review Focus 1: `now`를 바꿀 수 있는 서비스로 KST 23:59에 chestSkip 4회 후 5회째 `adLimit`, 1분 뒤(00:00 KST) 성공
  - expLife: 마지막 목숨 잃은 런 → claim 후 stage 복구, lives 1; 같은 런 두 번째 → `badAction`; 새 런 시작 후 다시 가능
  - chestSkip: 무료 상자 2개(cap) → `chestFull`
- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS
- [ ] **Step 5:** `verse8_checkpoint` "feat(accounts): rewarded ad claims with daily caps"

### Task 6: VXShop 지급과 서버 연결

**Files:**
- Modify: `src/game/rules/service.ts` (`grantPurchase`)
- Modify: `server/src/server.ts` (새 메서드, `$onItemPurchased`, `arrive`의 join에 stars, `profile`에 now)
- Modify: `tests/server.test.ts`
- Test: `tests/service.test.ts`, `tests/server.test.ts`

**Interfaces:**
- Consumes: `PRODUCTS`, `grantChests` (Task 1, 4), `docs/VERSE8_SDK_NOTES.md`의 `$onItemPurchased` 인자 (Task 0)
- Produces:
  - `grantPurchase(account: string, itemId: unknown, purchaseId: unknown): Promise<Profile>` — `vxPurchaseIds`(`.slice(-50)`)에 있으면 아무것도 안 함. 모르는 itemId는 `unknownPurchases`(`.slice(-50)`)에 `{itemId, purchaseId, at}` 기록만. `first_pack` 재구매(`firstPack` 이미 true)는 crystals 300만 지급(내 결정: 돈만 받고 아무것도 안 주지 않기 위해).
  - 서버 메서드(클라이언트 호출): `awaken(id)`, `setShardTarget(id)`, `openChest(kind, bundle)`(seed는 서버 `randomSeed()`), `claimAd(kind, ref, requestId)`. 모두 `$sender.account`.
  - `$onItemPurchased(...)` — Task 0 노트의 인자 형태대로, `accounts.grantPurchase` 호출.
  - `arrive`: `join(m, account, name, ownedOf(u), levelsOf(u), starsOf(u))` — `starsOf`는 service.ts에서 export(보유 챔피언만).

- [ ] **Step 1: 실패하는 테스트**
  - Review Focus 2: 같은 purchaseId 두 번 → crystals 100 한 번; `"bogus"` 상품 → crystals 그대로, `unknownPurchases` 1건
  - first_pack → crystals 300 + premium 굴림 3번(조각 증가), `firstPack` true; 두 번째 → crystals +300만
  - `tests/server.test.ts`: 스탠드인 store로 `openChest("normal", false)` 호출 시 gold 500 차감
- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** `npx vitest run`, `npm --prefix server test`, `npm --prefix server run typecheck` PASS
- [ ] **Step 5:** `verse8_checkpoint` "feat(server): vxshop grants and economy methods"

### Task 7: 클라이언트 API, 광고·VXShop 래퍼

**Files:**
- Modify: `src/net/client.ts` (`AccountsApi`, `OnlineAccounts`, `OfflineAccounts`)
- Create: `src/net/ads.ts`, `src/net/vxshop.ts`

**Interfaces:**
- Consumes: 서버 메서드 (Task 6), SDK 노트 (Task 0)
- Produces:
  - `AccountsApi`에 `awaken(id)`, `setShardTarget(id)`, `openChest(kind, bundle): Promise<{profile; rolls}>`, `claimAd(kind, ref, requestId): Promise<Profile>`
  - `OfflineAccounts.openChest`: seed는 `crypto.getRandomValues` (rules 밖이라 허용). `claimAd`는 `RuleError("offline")`.
  - `ads.ts`: `adsAvailable(): boolean` (세션 중 `unsupported_env`를 받으면 false 고정), `watchAd(placementId: string): Promise<{ ok: true; requestId: string } | { ok: false; reason: "unsupported" | "busy" | "skipped" }>` — `status === "rewarded"`일 때만 ok. 사용자 클릭 핸들러 안에서만 호출.
  - `vxshop.ts`: `shopItems(): Promise<Record<ProductId, { price: string } | null>>` (조회 실패 항목 null), `buy(id: ProductId): Promise<void>`, `onShopClose(fn): () => void` (닫히면 profile 다시 읽기용)

- [ ] **Step 1:** 구현 (SDK 래퍼는 단위 테스트 없이 타입 체크만; 규칙은 Task 3~6에서 테스트됨)
- [ ] **Step 2:** `npx tsc --noEmit`, `npx vitest run` PASS
- [ ] **Step 3:** `verse8_checkpoint` "feat(net): ads and vxshop wrappers"

### Task 8: 화면 — 챔피언 성장, 상점·상자·확률 공개, 광고 버튼

**Files:**
- Modify: `src/ui/Content.tsx` (ChampionsPanel: 레벨 10 비용(골드+조각), 각성 버튼·★ 표시, 조각 바와 해금 진행(x/30), 목표 챔피언 지정 버튼; `Crystals` 표시 컴포넌트 추가)
- Create: `src/ui/ShopPanel.tsx` (무료 상자 타이머 + 광고로 건너뛰기, 일반/고급/고급 11연, 상자 결과 보기, 확률 공개 화면, VXShop 상품(가격 null이면 버튼 비활성), 오프라인이면 광고·VXShop 숨김)
- Modify: `src/ui/TitleScreen.tsx:95` (골드 옆 크리스탈, 상점 진입 버튼)
- Modify: `src/ui/Panels.tsx:252-360` (EndScreen: 골드>0이면 "광고 보고 2배" 버튼; 원정 패배면 "광고 보고 목숨 +1"; 남은 횟수 `profile.adsLeft`)
- Modify: `src/App.tsx` (상점 패널 열기·profile 갱신 연결)
- Modify: `src/game/i18n.ts` (모든 새 문구와 에러 코드 `noShards`, `maxStars`, `noCrystals`, `noChest`, `chestFull`, `adUsed`, `adLimit`, `offline`)
- Modify: `src/ui/HelpPanel.tsx` (크리스탈·조각·각성·상자 설명)

- [ ] **Step 1:** 구현. 확률 표는 `chestOdds(kind)`만 사용(하드코딩 금지). 조각 배분(목표 70% / 무작위 30%)도 확률 화면에 표시.
- [ ] **Step 2:** `npx tsc --noEmit`, `npx vitest run` PASS
- [ ] **Step 3:** `npx vite --mode offline --port 5188`(preview 도구로)에서 확인: 상자 열기 → 조각 증가, 레벨 6 올리기, 각성, 확률 화면, 오프라인에서 광고·VXShop 버튼 없음. 가로 모바일 크기(812×375)에서 상점 화면이 넘치지 않는지 스크린샷.
- [ ] **Step 4:** `verse8_checkpoint` "feat(ui): growth, shop, chests, odds, ad buttons"

### Task 9: 밸런스 시뮬레이션과 수치 확정

**Files:**
- Create: `tests/balance.test.ts`
- Modify: `src/game/rules/economy.ts` (필요 시 `LEVEL_STEP_HIGH`, `STAR_STAT`, `STAR_SKILL`)

**Interfaces:**
- Consumes: `lineUp` (stars 포함, Task 2), `simulate` (`battle.ts:600`), `CHAMPIONS`

- [ ] **Step 1: 테스트 작성** — 시드로 고른 4챔피언 조합 200개(조합은 `Rng(1)`로 `CHAMPIONS`에서 뽑기), 양 팀 같은 조합·아이템 없음·tactic none. A팀 Lv10 ★3, B팀 Lv5 ★0. 좌우 바꿔 한 번씩(400판). 무승부는 0.5승. `expect(winRate).toBeGreaterThanOrEqual(0.7)`, `toBeLessThanOrEqual(0.8)`. 측정값을 `console.log`.
- [ ] **Step 2:** `npx vitest run tests/balance.test.ts` 실행, 승률 기록
- [ ] **Step 3:** 범위 밖이면 `LEVEL_STEP_HIGH`부터, 그다음 `STAR_STAT`·`STAR_SKILL` 조정하고 Step 2 반복. Task 1·2 테스트의 기대값(1.39 등)도 같이 고친다.
- [ ] **Step 4:** `npx vitest run` 전체 PASS
- [ ] **Step 5:** `verse8_checkpoint` "balance(growth): full growth wins N% vs level 5" (N은 측정값). 설계 문서 6장에 확정 수치 반영.

### Task 10: 수동 테스트 문서와 출시 전 점검

**Files:**
- Create: `docs/UI_MANUAL_TEST.md`
- Modify: `CLAUDE.md` (경제 한 단락: economy.ts 위치, 광고·VXShop 래퍼 위치, 확률 공개 의무)
- Modify: `docs/ADS_VFX_PLAN.md` (광고·결제 절을 새 설계 문서로 대체한다는 한 줄)

- [ ] **Step 1:** `UI_MANUAL_TEST.md`: VXShop 상품 등록(사용자: crystal_s/m/l, first_pack id와 가격), 배포 후 실기기 가로에서 결제 1회 → 크리스탈 반영·새로고침 유지, 광고 3종 각각 시청 → 보상, 광고 닫기(건너뛰기) → 보상 없음, 한도 소진 표시.
- [ ] **Step 2:** 전체 점검: `npx tsc --noEmit`, `npx vitest run`, `npm --prefix server test`, `npm --prefix server run typecheck`, `npx vite build` 후 `dist/index.html`에 `GAME_SIZE_RESPONSE` 있음.
- [ ] **Step 3:** `verse8_checkpoint` "docs: economy manual test and notes". 배포(`verse8_deploy`/푸시)는 사용자 확인 후.
