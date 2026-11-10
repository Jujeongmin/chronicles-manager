# Auto Battle Chronicles | 오토배틀 크로니클

나인크로니클 에셋으로 만든 2D 도트 오토배틀러. 몬스터를 뽑아 합성하고, 다른 플레이어가 저장한 덱과 싸워 랭킹을 올린다.

## 규칙

- 매 라운드 골드 10. 유닛 3골드, 새로고침 1골드, 판매 1골드.
- 같은 유닛 3개면 자동 합성(최대 3성).
- 10승 또는 3패로 원정 종료. 승수에 따라 랭크 점수 증감.
- 6종족 × 4유닛, 같은 종족 2·4마리 시너지.

## 구조

| 경로 | 내용 |
| --- | --- |
| `src/game/rules/` | 전투, 상점, 매칭, 랭킹. 클라이언트와 서버 공용 |
| `src/game/view/FieldView.ts` | 480×270 캔버스 렌더러 |
| `src/ui/` | React 화면 |
| `src/net/api.ts` | Verse8 서버 또는 오프라인 연습 |
| `server/src/server.ts` | Verse8 저장소 연결 |
| `scripts/bake-units.mjs` | Spine → 도트 스프라이트 변환 |
| `scripts/bake-fx.mjs` | 이펙트 도트 변환 |

서버는 클라이언트 결과를 믿지 않는다. 라운드의 행동 목록을 규칙으로 다시 실행하고, 전투도 서버에서 계산해 점수를 정한다.

## 명령

```bash
npm run dev
npx vitest run
npm --prefix server test
npx vite build
```

## 크레딧

- 캐릭터·이펙트: Nine Chronicles 에셋 라이브러리
- 배경: PixelLab 생성
- 글꼴: Galmuri (SIL OFL, `src/assets/fonts/ofl.md`)
