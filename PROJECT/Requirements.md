# Requirements — Auto Battle Chronicles

See `CLAUDE.md`. Rules in `src/game/rules/` run on both client and server and must stay deterministic.
The server never trusts client results: it replays a round's actions and computes the fight itself.
