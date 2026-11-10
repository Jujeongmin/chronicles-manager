# Requirements — Chronicles Manager

See `CLAUDE.md`. Rules in `src/game/rules/` run on both client and server and must stay deterministic
(seeded randomness, no `Math.random`, no trig, no DOM). The server checks every action against the rules
and decides each set's fight; clients only replay it from the same seed and teams.
