# Verse8 광고·VXShop SDK 메모

출처 (2026-12-08 확인, 문서 갱신일 2026-09-17):
- https://docs.verse8.io/ko/docs/ads/intro
- https://docs.verse8.io/ko/docs/ads/server-verification
- https://docs.verse8.io/ko/docs/vxshop/implementing-shop-vanilla
- 설치된 타입: `node_modules/@verse8/ads/dist/index.d.ts` (0.5.x), `node_modules/@verse8/platform/dist/vanilla.d.ts` (2.1.x)

## 광고 `@verse8/ads`

- `import { Verse8Ads } from "@verse8/ads"`. `init(opts?)`는 선택.
- `Verse8Ads.showRewarded({ placementId, requestId?, timeoutMs? })` → 항상 resolve, throw 안 함.
- 결과: `{ status: "rewarded", reward, requestId }` | `{ status: "dismissed", requestId }` | `{ status: "failed", error: { code: "busy" | "timeout" | "unsupported_env" | "platform_error" }, requestId }`.
- `"rewarded"`일 때만 보상. `reward`는 화면용 힌트, 보상량은 서버 표에서.
- 사용자 클릭/탭 안에서만 호출. 페이지 로드 때 호출 금지.

서버 검증
- `GET https://ads-verifier.verse8.io/ads/status?requestId=<id>` (인증 없음). 200 + `verified` → 지급, `dismissed`/`failed` → 거절, 202 `pending` → 잠깐 뒤 재시도.
- 같은 requestId는 계속 `verified`로 응답 → 서버가 (계정, requestId)를 기록해 중복 지급을 막아야 한다.
- Agent8 GameServer 내장 검증은 "곧 출시". 서버 샌드박스 타입(`@agent8/gameserver-node`)에 `fetch`가 없다. 이 게임은 런타임에 `fetch`가 있으면 검증하고, 없으면 하루 한도만으로 지급한다(설계 문서 9장, 사용자 결정).

## VXShop `@verse8/platform/vanilla`

- `import { VXShop } from "@verse8/platform/vanilla"` — `init(opts?)`, `getItem(productId): VXShopItem | undefined`, `getItems()`, `buyItem(productId): void`(결제 창 열기), `refresh(): Promise<void>`(5초 throttle), `onClose(cb): () => void`, `subscribe(listener): () => void`, `getState()`.
- Verse8 iframe 안에서는 `init()`만으로 동작.
- `VXShopItem.price: number` (VX 단위), `purchasable`, `purchaseLimitReached`, `stock`.
- `onClose` payload `{ purchased, productId, action }`는 안내용. 지급 근거로 쓰지 않는다.

## 서버 지급

```ts
async $onItemPurchased({ account, purchaseId, productId, quantity, metadata }) { ...; return { success: true }; }
```
- 플랫폼의 재전송 여부가 문서에 없어 `purchaseId`로 직접 중복 방지.
- productId는 VX Shop 대시보드와 정확히 같아야 한다: `crystal_s`, `crystal_m`, `crystal_l`, `first_pack` (`economy.ts` `PRODUCTS`). 상품 등록은 `verse8_vxshop` 도구 또는 대시보드에서, 판매 시작은 사용자 확인 후.
