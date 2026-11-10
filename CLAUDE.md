# Auto Battle Chronicles (오토배틀 크로니클)

Verse8 web game for the Nine Chronicles game jam: a 2D pixel auto-battler with asynchronous PvP ranking
(Vite + React + TypeScript + Canvas 2D, server in `server/src/server.ts`).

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
