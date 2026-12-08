# Chronicles Manager (크로니클 매니저)

Verse8 web game for the Nine Chronicles game jam: a live 2v2 coaches' match in pixel art. Four coaches
(bots fill empty seats) in two teams ban and pick two champions each, give them supply items, and the
teams' four champions auto-battle, best of three sets. Season ladder. (Vite + React + TypeScript +
Canvas 2D, server in `server/src/server.ts`.) Champions are the 49 units of `units.ts`, raised by
`CHAMP_BOOST` per cost and `CHAMP_FURY` (balanced by simulation, see git history).

- A match is `MatchState` in `src/game/rules/match.ts`, stored as JSON in room state (`match`). The
  server's `$roomTick` calls `advance()`; player calls `act()`. Offline practice runs the same functions
  in the browser (`LocalMatch` in `src/net/client.ts`). Accounts/ladder: `src/game/rules/service.ts`.
- All player-facing text goes through `src/game/i18n.ts` (Korean and English); rules throw error codes.
- Content for few players (all in `match.ts` / `service.ts`): recorded coaches (`records` collection, seated in
  empty ranked seats as `PlayerState.rec`), expedition (`mode: "expedition"`, private `x…` rooms, one set per
  stage), gold and buying champions (8 `STARTER_CHAMPIONS`, the rest bought; `mayPick` lends any when none
  owned is open), mastery (cosmetic). Balance numbers sit at the top of `service.ts` and `match.ts`.
- Verse8 deletes a room (state and ticks) when its last user leaves. A running match is then carried by its
  row in the `savedMatches` collection (id = room id, `due` = when it is decided with nobody back): `profile`,
  `ladder` and `arrive` in the server end and pay such matches. `tests/server.test.ts` covers this with a
  stand-in store that deletes empty rooms; the sandbox behind `npm --prefix server test` does not.
- Music streams from the nine-chronicles-assets GitHub Pages site (`src/game/audio/music.ts`).
- Economy (design: `docs/superpowers/specs/2026-12-08-monetization-volume-design.md`): numbers and pure sums in
  `src/game/rules/economy.ts` (levels to 10, stars, chests, ads, VX Shop products), account changes in
  `service.ts`. Growth counts in ranked play on purpose; `tests/balance.test.ts` keeps full growth vs level 5
  near 75%. Ads only through `src/net/ads.ts`, VX Shop only through `src/net/vxshop.ts`; the server pays
  (`claimAd`, `$onItemPurchased`). Chest odds must stay published (Korean law): the odds screen is built from
  `chestOdds()`. SDK notes: `docs/VERSE8_SDK_NOTES.md`, manual test: `docs/UI_MANUAL_TEST.md`.

- This folder is the Verse8 original. Remote `origin`, branch `develop`: **a push auto-deploys.** Confirm before pushing.
- The GitLab token lives only in `.git/config`. Never write it into files, docs or commits.
- Do not delete or edit `.agent8.lock` or `.env` (they tie the project to its deployed game and server data).
- Keep `GAME_SIZE_RESPONSE` in `index.html`, `import "./storageFallback"` first in `src/main.tsx`, and
  `base: "./"`, `resolve.dedupe`, `optimizeDeps.include`, `cssCacheBust()` in `vite.config.ts`.
- Replacing a file in `public/` needs a new file name: the deployed server keeps serving the old one.
- Rules live in `src/game/rules/` and are shared with the server: seeded randomness only, no `Math.random`,
  no trig, no DOM. No inline IIFEs or `as` casts inside spreads there (the server sandbox rejects them).
- Before a push: `npx tsc --noEmit`, `npx vitest run`, `npm --prefix server test`, `npm --prefix server run typecheck`, `npx vite build`.
- `rollup` is pinned in `overrides`: newer native builds are blocked by this PC's Windows application control.
- Dev server without Verse8: `npx vite --mode offline --port 5188` (needs `.env.offline.local` with `VITE_AGENT8_VERSE=`).
- Talk to the user in Korean.
