# Structure — Chronicles Manager

- `src/game/rules/`: match rules (draft, sets, bots, rejoin), battle simulation, items, units, accounts
  (shared with the server)
- `src/game/view/`: canvas battle replay (`FieldView`), loading-screen duel (`Duel`), asset loading
- `src/ui/`: React screens (title, draft, set prep, end, help, tutorial)
- `src/net/client.ts`: online match (room subscription plus `peek` fallback) and offline practice
- `server/src/server.ts`: Verse8 server (matchmaking, actions, room tick, rejoin, settlement)
- `scripts/`: Spine and effect baking to pixel sprites, thumbnail
- `public/assets/`: baked units, effects, backgrounds, item icons, art
