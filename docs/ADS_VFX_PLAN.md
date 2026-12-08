# 광고 + VFX 기획안 (Chronicles Manager)

> 상태: 기획 초안. ⚠ 표시는 사용자 결정이 필요한 규칙.
> **광고(1장)·VXShop(2장)은 `docs/superpowers/specs/2026-12-08-monetization-volume-design.md`로 대체됨. VFX(3장)만 유효.**

## 0. 현재 상태 (확인한 것)

- 이 저장소는 3D 탑다운 RPG가 아니라 **Chronicles Manager**: 2v2 감독 대전, Canvas 2D 도트, React UI.
- 광고 코드 없음 (`@verse8/ads`, `showRewarded` 검색 결과 0건).
- 재화: 골드. 지급은 서버 `settleOne`(`src/game/rules/service.ts`)이 경기당 1회. 랭크 승 +50 / 패 +20, 원정 승 10+5×스테이지 / 패 0. 용도는 챔피언 구매·레벨업.
- 전투 이펙트: `FieldView.ts`의 `addFx`/`drawFx`. 스프라이트 13종(hit, slash, magicHit, explosion, heal, shield, frost, spark, poison, death, buff, arrow, orb)을 `scripts/bake-fx.mjs`로 구움 → `public/assets/fx/`.
- 결과 화면 `EndScreen`(`src/ui/Panels.tsx`)에 `result.gold`가 이미 들어온다.
- 서버 규칙 코드(`src/game/rules/`)는 시드 난수만, `Math.random`·DOM 금지.

## 1. 광고 (리워드만)

원칙: 강제 광고 없음. 유저가 버튼을 눌렀을 때만. `status === "rewarded"`일 때만 보상. `unsupported_env`면 그 세션 광고 버튼 숨김, `busy`면 잠금. 오프라인 연습에서는 버튼 숨김(서버 골드 없음).

| # | 위치 | 보상 | 서버 검증 |
|---|---|---|---|
| A1 | 결과 화면 (골드 > 0일 때) | 이번 경기 골드 **×2** (추가분 = `result.gold`) | `claimAdBonus(matchId, requestId)`: `lastMatch === matchId`, 경기당 1회, `adRequestIds` 중복 방지(`.slice(-50)`), `$lock` 안에서 지급 |
| A2 | 상점/챔피언 화면 | 무료 골드 +N, 하루 K회 ⚠ | 날짜 키별 횟수 서버 카운트 |
| A3 | 원정 패배 화면 | 목숨 +1 (런당 1회) ⚠ | `expLives`/`expStage` 서버 갱신, 런당 사용 기록 |

추천 1차: **A1만**. 새 규칙이 없고(기존 골드 2배), 위험이 가장 작다. A2·A3는 밸런스 규칙이라 결정 후 추가.

구조
- `src/net/ads.ts` 신규: `Verse8Ads` 호출을 이 한 곳에만. `canShow()`, `watch(placementId)`.
- 서버: `server/src/server.ts`에 `claimAdBonus` 추가, 로직은 `service.ts`(테스트 가능하게). 함수명에 `$` 금지.
- 문구는 `src/game/i18n.ts` (KO/EN 둘 다).
- 테스트: `tests/`에 중복 호출, 다른 matchId, 패배 0골드, 동시 호출.

## 2. VXShop (결제)

직접 결제 구현 금지. 클라이언트 `@verse8/platform/vanilla`, 지급은 서버 `$onItemPurchased`(`$lock` + `purchaseId` 중복 방지).

후보 상품 ⚠ (가격은 VXShop 조회값 사용, 못 받으면 구매 버튼 비활성)
- V1 골드 팩 (소/중/대)
- V2 광고 제거 대신 "광고 보상 2배 패스" (광고 비중이 낮으므로 후순위)
- V3 챔피언 영구 해금 (현재 골드로 사는 8 스타터 외 챔피언 일부)

추천: V1 골드 팩부터. 골드 싱크(챔피언 구매·레벨업)가 이미 있어서 바로 쓸모가 있다. V3는 골드 경제와 겹치니 가격 설계 후.

## 3. VFX

현재 이펙트는 전투 화면에만 있고 UI·결과·보상에는 거의 없다. 우선순위 순.

| # | 장면 | 연출 |
|---|---|---|
| F1 | 전투: 치명타 | 큰 스파크 + 0.05초 히트스톱 + 약한 화면 흔들림 |
| F2 | 전투: 처치 | 파편 파티클 버스트(팀색), 기존 `death`에 덧입힘 |
| F3 | 전투: 스킬 시전 | 시전자 발밑 팀색 링 + 투사체 꼬리 |
| F4 | 세트 승리 / 매치 결과 | 승리: 꽃가루·골드 비 / 패배: 어두운 비네트 |
| F5 | 골드 획득 | 코인이 결과 패널에서 골드 숫자로 날아감 + 카운트업. **광고 2배 성공 시 코인 폭발** |
| F6 | 밴픽: 픽 확정 | 초상화 플래시 + 링 / 밴은 도장 찍기(슬램) |
| F7 | 챔피언 레벨업·구매 | 반짝임 + 카드 빛 번짐 |

제작 방법
- 새 스프라이트: PixelLab `vfx_workbench`(무료)로 도트 이펙트 제작 → 내보내 `public/assets/fx/`. **기존 파일 교체 금지, 새 파일명**(배포 서버 캐시), `FX` 메타 등록.
- 코드 파티클(F2, F4, F5): 캔버스 위 소형 파티클 풀. 최대 개수 상한, `new` 최소화, 화면 전환 시 정리(메모리 체크리스트).
- 파티클 난수는 뷰 쪽에서만 (규칙 코드와 분리). 결과는 서버 판정에 영향 없음.
- 모바일 성능: 파티클 상한 ~80, 설정에 "이펙트 줄이기" 토글 고려.

## 4. 단계

1. **P1**: `@verse8/ads` 설치, `ads.ts`, A1 서버+UI, 서버 테스트. F5(코인 연출)를 같이 → 광고 보상이 눈에 보이게.
2. **P2**: 전투 VFX F1~F3, 결과 VFX F4.
3. **P3**: VXShop V1 + 수동 결제 테스트 문서(`UI_MANUAL_TEST.md`).
4. **P4**: F6·F7, 필요하면 A2·A3·V3.

푸시 전 점검(CLAUDE.md): `npx tsc --noEmit`, `npx vitest run`, `npm --prefix server test`, `npm --prefix server run typecheck`, `npx vite build`. 푸시 = 자동 배포라 확인 후에만. 배포 후 모바일 실기기(가로)에서 광고·결제 확인.

## 5. 결정 필요

1. 광고 1차 범위: A1만 vs A1+A2 vs A1+A2+A3
2. A1 보상 배수: ×2 (추천) 또는 +고정량
3. VXShop 상품 구성과 가격 (V1 골드 팩 단위)
4. VFX 1차: 전투 먼저(F1~F3) vs 보상 연출 먼저(F5)
5. 이 폴더에 `verse8_attach`(훅·AGENTS.md 설치, 커밋은 `verse8_checkpoint` 강제) 실행해도 되는지
