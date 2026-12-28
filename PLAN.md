# Build plan

1. Board, Learn and Drill for the Italian Game, online on free hosting
2. Spaced repetition per position, timed sessions, progress, streak, backup export/import
3. Why and Punish exercises, plus Caro-Kann, Slav and London
4. Chess.com import
5. Play it out against a ~600-strength bot

## Decisions to remember

- **Chess.com import: ignore games the player abandoned** (Chess.com result code `abandoned`
  on the player's side). These are games interrupted by real life, so they say nothing about
  opening knowledge. Losing on time (`timeout`) after only a few moves is usually the same thing
  and must be handled too. Needs an automated test in stage 4.
- The Chess.com username is typed into the app and kept on the device, never in this repository.
- Progress is stored per *position*, not per line, so stage 2 can schedule reviews on top of it.
- Branch weights in the content files are estimates of what ~600-rated opponents play.
  Stage 4 compares them with real games.
