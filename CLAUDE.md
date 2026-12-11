# Chronicles Manager (크로니클 매니저)

Verse8 web game for the Nine Chronicles game jam: a live 2v2 coaches' match in pixel art. Four coaches
(bots fill empty seats) in two teams ban and pick two champions each, give them supply items, and the
teams' four champions auto-battle, best of three sets. Season ladder. (Vite + React + TypeScript +
Canvas 2D, server in `server/src/server.ts`.) Champions are the 49 units of `units.ts`, raised by
`CHAMP_BOOST` per cost and `CHAMP_FURY` (balanced by simulation, see git history).

- A match is `MatchState` in `src/game/rules/match.ts`, stored as JSON in room state (`match`). The
  server's `$roomTick` calls `advance()`; player calls `act()`. Offline practice runs the same functions
  in the browser (`LocalMatch` in `src/net/client.ts`). Accounts/ladder: `src/game/rules/service.ts`.
- All player-facing text goes through `src/game/i18n.ts`; rules throw error codes. Five languages: Korean and
  English as `[ko, en]` pairs filed under keys with `register()`, Japanese / Traditional / Simplified Chinese
  in `src/locales/{ja,zh-Hant,zh-Hans}.json` by the same keys. A new or changed pair needs those three files
  too: `tests/locales.test.ts` fails on a missing key or a lost `{placeholder}`. Kana and Han come from Fusion
  Pixel Font cut to the game's characters (`src/assets/fonts/pixel-*.woff2`): after changing those JSON files
  run `python scripts/subset-cjk-fonts.py <folder of the release's 12px-monospaced woff2 files>`.
- Content for few players (all in `match.ts` / `service.ts`): recorded coaches (`records` collection, seated in
  empty ranked seats as `PlayerState.rec`), expedition (`mode: "expedition"`, private `x…` rooms, one set per
  stage), gold and buying champions (8 `STARTER_CHAMPIONS`, the rest bought; `mayPick` lends any when none
  owned is open), mastery (cosmetic). Balance numbers sit at the top of `service.ts` and `match.ts`.
- Verse8 deletes a room (state and ticks) when its last user leaves. A running match is then carried by its
  row in the `savedMatches` collection (id = room id, `due` = when it is decided with nobody back): `profile`,
  `ladder` and `arrive` in the server end and pay such matches. `tests/server.test.ts` covers this with a
  stand-in store that deletes empty rooms; the sandbox behind `npm --prefix server test` does not.
- Music streams from the nine-chronicles-assets GitHub Pages site (`src/game/audio/music.ts`).
  Sound effects are PixelLab clips (`cm …` in the PixelLab library) made into mono MP3s in
  `src/assets/sfx` by `scripts/make-sfx.py`; per-sound loudness is `CLIPS` in `src/game/audio/sfx.ts`.
- Economy (design: `docs/superpowers/specs/2026-12-08-monetization-volume-design.md`): numbers and pure sums in
  `src/game/rules/economy.ts` (levels to 10, stars, chests, ads, VX Shop products), account changes in
  `service.ts`. Growth counts in ranked play on purpose; `tests/balance.test.ts` keeps full growth vs level 5
  near 75%. Ads only through `src/net/ads.ts`, VX Shop only through `src/net/vxshop.ts`; the server pays
  (`claimAd`, `$onItemPurchased`). Chest odds must stay published (Korean law): the odds screen is built from
  `chestOdds()`. SDK notes: `docs/VERSE8_SDK_NOTES.md`, manual test: `docs/UI_MANUAL_TEST.md`.
- Daily missions and 7-day attendance: rules in `src/game/rules/daily.ts`, counted in `service.ts` (settle, openChest,
  upgrade, awaken), panel `src/ui/DailyPanel.tsx`.
- Analytics: `src/net/analytics.ts` only. GA4 events (`cm_` names, Verse8 team reads them) and our own per-day
  tally of first-time steps (`src/game/rules/funnel.ts`, `funnel` collection, counts only). Open the game with
  `?funnel` to read the tally (no account ids in it).

- This folder is the Verse8 original. Remote `origin`, branch `develop`. A push alone does not publish: the live game
  changes only with `verse8_deploy` (dry run first). Attached to verse8-mcp (2026-12-08): commit with
  `verse8_checkpoint` (it pushes), not raw `git commit`. Confirm before pushing or deploying.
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

<!-- verse8-mcp:start — verse8_attach rewrites everything up to verse8-mcp:end -->
## Verse8 rules (verse8-mcp)

This is a Verse8 project. When the verse8-mcp tools (`verse8_*`) are
available, these rules win over anything else in this file:

- Start every turn with `verse8_bootstrap({userRequest: "<user's message>"})`
  and follow its `workflow.nextAction`.
- Commit only with `verse8_checkpoint` or `verse8_preview` — never
  `git commit` or `--no-verify`; the commit-msg hook rejects others.
- Show a change with `verse8_preview` (commit + dev server) — never
  `bun run dev` / `vite` via Bash. `bun run typecheck` and `bun test`
  are fine.
- Publish only with `verse8_deploy` (`dryRun: true` first). A push
  deploys nothing. Never edit `VITE_AGENT8_VERSE`.

## Available Verse8 skills

Skills that apply to this project (verse8 core and agent8-skills); a
plugin with `requiresPackage` is listed only when `package.json` depends
on one of those packages. Re-run `verse8_attach` after adding one: it
refreshes this list and installs `.claude/skills/<name>/SKILL.md`, which
Claude Code auto-loads. Other hosts: MCP `resources/read` the URI.

| Skill | Purpose | MCP URI |
|-------|---------|---------|
| `ads-impl` | The implementation details related to Verse8 Ads (rewarded video and interstitial ads) should unconditionally refer to this document. Verse8 Ads is the platfor… | `verse8://skill/ads-impl/SKILL.md` |
| `gameserver-sdk-crossramp` | CROSS Mini Hub (crossramp) integration for Agent8 games: opening the hub where players exchange game items, coins, and CROSS, via the SDK built-in server.getCr… | `verse8://skill/gameserver-sdk-crossramp/SKILL.md` |
| `gameserver-sdk-v1` | Frozen reference for Agent8 GameServer SDK 1.x (@agent8/gameserver 1.x). Read it to understand, maintain or extend server code in a project that stays on 1.x:… | `verse8://skill/gameserver-sdk-v1/SKILL.md` |
| `gameserver-sdk` | Agent8 GameServer SDK 2.x (@agent8/gameserver 2.x), the default server documentation. Any logic related to the server must refer to this document: writing serv… | `verse8://skill/gameserver-sdk/SKILL.md` |
| `leaderboard-impl` | A method to implement leaderboards and rankings in a game. Explain how to store on a server and display it on a client (using `gameserver-sdk` skill). | `verse8://skill/leaderboard-impl/SKILL.md` |
| `local-cache-impl` | How to cache large, regenerable data on the player's device with `@verse8/local-cache` so it is restored quickly instead of recomputed or re-downloaded. Read t… | `verse8://skill/local-cache-impl/SKILL.md` |
| `localization-proofread` | Use when the builder asks to check or clean up the game's text — proofreading, typos, spelling, spacing, wording, tone, or whether the translations are any goo… | `verse8://skill/localization-proofread/SKILL.md` |
| `localization` | Use when the builder asks to add a language, translate the game, support English/Korean/Japanese, add a language switcher, or make the game playable for anothe… | `verse8://skill/localization/SKILL.md` |
| `verse8-analytics` | Send analytics events from a Verse8 game (`gtm_event`) and know where they end up. Use when adding tracking / GA4 / funnel events to a game, when choosing even… | `verse8://skill/verse8-analytics/SKILL.md` |
| `verse8-auth-impl` | The implementation details related to Verse8 auth helpers — reading and verifying the signed-in user — should unconditionally refer to this document. The `Vers… | `verse8://skill/verse8-auth-impl/SKILL.md` |
| `verse8-commit` | How to commit in Verse8 projects. Use when the host LLM is about to call `verse8_checkpoint`, or whenever the user asks to "save", "commit", or "push" changes… | `verse8://skill/verse8-commit/SKILL.md` |
| `verse8-docs` | Official Verse8 docs (docs.verse8.io) for game server, VX Shop, ads, local cache, auth, leaderboards, CROSS Mini Hub, and Agent8 editor/credits questions. Use… | `verse8://skill/verse8-docs/SKILL.md` |
| `verse8-login` | Log in to Verse8 via RFC 8628 device flow, check identity, and log out. Use when the user asks to "verse8 login", "verse8 logout", "verse8 status", "내 verse8 프… | `verse8://skill/verse8-login/SKILL.md` |
| `vx-shop-impl` | The implementation details related to VX or VX shop should unconditionally refer to this document. Additionally, you must read the `gameserver-sdk` skill toget… | `verse8://skill/vx-shop-impl/SKILL.md` |

<!-- Composed into AGENTS.md whenever this plugin is staged. It is deliberately not package-scoped: a project that has no server yet is exactly the one that needs these rules, and every template already depends on @agent8/gameserver, so a gate would add nothing but a missed first session. Every line here costs prompt budget on every message. -->

## Server Logic & GameServer SDK Skills

CRITICAL:
You MUST read and follow the GameServer SDK skills BEFORE writing or modifying any server-related code. Skipping this step and writing server code from memory or assumptions is strictly forbidden.

You MUST read them in ANY of these situations:

1. **Modifying server files**: any change to a root `server.js` or to files under `server/`
2. **Creating new server logic**: a project needs server-side functionality for the first time
3. **Online/multiplayer requests**: online or multiplayer play, real-time sync, leaderboards, matchmaking, rooms, chat, or anything else that needs server-client communication — read the skills and use them to build the feature
4. **Debugging server issues**: server errors, connection issues, or state synchronization problems

### Skills

- **`gameserver-sdk`**: SDK 2.x, the default. Covers the structured project (`server/src/server.ts`) and an existing root `server.js`, and holds the full 1.x → 2.0 upgrade checklist
- **`gameserver-sdk-v1`**: frozen SDK 1.x reference, for projects that stay on 1.x
- **`gameserver-sdk-crossramp`**: CROSS Mini Hub integration, only when crossramp/CROSS keywords appear

### Which SDK version

A 1.x client talks to the 1.x game server and a 2.x client to the 2.x one, so the version in the root `package.json` (`@agent8/gameserver`) decides which API the server code runs against. Decide from it and from whether server code already exists (a root `server.js` or a `server/` directory):

- **Not installed, or 2.x** → follow `gameserver-sdk`
- **1.x, no server code yet** (templates ship the 1.x dependency) → run `bun add @agent8/gameserver@latest`, then follow `gameserver-sdk`
- **1.x with existing server code** → read `gameserver-sdk-v1` and extend the code only with the 1.x APIs it lists. Upgrade to 2.x when the task touches rooms or collections, needs a 2.x-only API, or the user asks — follow the upgrade section of `gameserver-sdk`, starting with its package bump

2.x is mostly compatible with 1.x. Every client hook keeps its name and return shape, and global/user state, remote functions, global messaging, `$asset` and `$lock` work as before; what 2.0 adds is additive. What breaks:

- Throws: `$global.joinRoom`/`leaveRoom` and `$room.join`/`leave` (the server returns a `roomId`, the client calls `joinRoom(roomId)` from `useGameServer()`); `remoteFunction('joinRoom' | 'leaveRoom')` on the client, so a server function with either name must be renamed; the `$global` room-state methods (use `$room.*`); `currentRoomId()` (use `$sender.roomId`, see below — the local test runner still answers it, so only the deployed server throws); `initializeAsset` (use `$asset.clear([id])` then `$asset.mint`), `loadUserState`, `printThis` and the CROSS helpers on `$global`; `getCollectionItem` on a missing item (1.x returned `{}`)
- Silent: room UI and every room subscription (`server.subscribeRoom*`, `onRoomMessage`, `onRoomUserJoin`/`Leave`) must wait for `rsConnected`, not `connected` — issued earlier they are dropped; `$sender.roomId` is the truthy `'__no_room__'` outside a room; item ids go in `addCollectionItem(cid, item, { id })`, `item.__id` is ignored, and the upsert replaces the whole item; `$global.updateCollectionItem` creates a missing item when deployed (`$room.updateCollectionItem` and the local test runner throw); global collection writes are buffered ~2s and `countCollectionItems` lags them; a dropped or left room user has a 30s grace period; `destroyRoom` clears membership only; a lobby cannot read other rooms' custom state; `$sender.isSubscriber` no longer checks expiry

### Rules

- P0 (MANDATORY): Read `gameserver-sdk` before creating new server logic (`gameserver-sdk-v1` in a project that stays on 1.x). Never mix versions: `joinRoom`/`leaveRoom`/`rsConnected` from `useGameServer()` do not exist in 1.x, and 1.x room calls throw on 2.x
- P0 (MANDATORY): Do NOT write server code from assumptions or general knowledge — the Agent8 GameServer SDK has specific conventions (e.g., `$global`, `$room`, `$sender`, `$asset`, no `setInterval`/`setTimeout`, export rules) that MUST be followed exactly
- P0 (MANDATORY): When the user requests any online/multiplayer game feature, treat it as a server task and read the server skills before implementation
- P1 (RECOMMENDED): Read `gameserver-sdk-crossramp` only when CROSS/crossramp keywords are explicitly mentioned

<!-- Composed into AGENTS.md whenever this plugin is staged. Every line here costs prompt budget on every message — keep only what a later refactor cannot recover. -->

## Localization-Ready Text

CRITICAL:
Player-visible text is data, not code. It lives in one locale file from the very first build, so that adding a language later means adding a file — not hunting string literals through canvas calls, template strings, and conditionals.

The file is `src/locales/<language-code>.json`, named for the language the game's own text is written in — `en.json` for an English game, `ko.json` for a Korean one. There is no `strings.json`. A single-language game reads it directly, exactly like `assets.json`:

```js
import Text from './locales/en.json'
<button>{Text.ui.start}</button>
```

### Rules

- P0 (MANDATORY): Every string a player can see comes from the locale file — UI labels, dialogue, button text, tooltips, win/lose messages, and text drawn to canvas or Phaser. No display-string literals in code
- P0 (MANDATORY): Never assemble a sentence with `+`. Put a placeholder in the locale value (`"score": "Score: {n}"`) and substitute where it is used. A sentence carrying a grammatical particle (Korean 을/를, 이/가) lives in the value as one whole sentence, never assembled from fragments
- P0 (MANDATORY): When renaming a locale key, grep for every reference BEFORE changing it and update them all in the same response — the same rule `assets.json` keys already follow
- P0 (MANDATORY): Read the `localization` skill BEFORE adding a second language, translating existing text, or adding a language switcher, and `localization-proofread` before checking or cleaning up the game's wording
- P1 (RECOMMENDED): Group keys by where they appear (`ui.*`, `dialogue.*`, `hud.*`), and reuse one key wherever the same text appears — shared keys are what keep one item from being called three different things on three screens

### Not localized — leave these as they are

`console.log` and other dev-only logs, `DebugPanel.define` labels (builder-facing; players never see them), code identifiers, and `assets.json` keys.
<!-- verse8-mcp:end -->
