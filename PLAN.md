# Build plan

1. Board, Learn and Drill for the Italian Game, online on free hosting
2. Spaced repetition per position, timed sessions, progress, streak, backup export/import
3. Why and Punish exercises, plus Caro-Kann, Slav and London
4. Chess.com import
5. Game review: go through the last Chess.com game move by move (see below)
6. Play it out against a ~600-strength bot

## Decisions to remember

- **Chess.com import: ignore only games the player abandoned** (result code `abandoned` on the
  player's side). Games lost on time (`timeout`) DO count, however short: the player confirmed this.
  Needs an automated test in stage 4.
- The Chess.com username is typed into the app and kept on the device, never in this repository.
- Progress is stored per *position*, not per line, so stage 2 can schedule reviews on top of it.
- Branch weights in the content files are estimates of what ~600-rated opponents play.
  Stage 4 compares them with real games.
- The player uses an iPhone.

## Adapting to the player's level

Requested after stage 1: training should grow with the player's real Chess.com rating, so they are
not stuck on 600-level material.

- Stage 3: every line and Punish position gets a `level` (the rating from which it is worth
  learning). Basics come first; deeper and rarer lines are tagged for later.
- Stage 4: read the current rating from Chess.com's free stats and turn it into a level. Use bands
  of about 200 points, and only move after the rating has settled in a new band, so a good or bad
  evening changes nothing. The level decides which lines are introduced and which opponent replies
  are common. Show it on screen, with a manual override. Without a connection, keep the last level.
- Stage 6: the bot's strength follows the same level.
- Moving up never deletes or resets what has been learned.

## Game review

Requested during stage 3: review the last played Chess.com game the way a premium account can.

- Stockfish runs on the phone, in the background, so it is free and works without an account.
- Label every move (best, excellent, good, inaccuracy, mistake, blunder, plus book moves and missed
  wins), with an accuracy score for both sides and a graph of who was ahead.
- Explain each of the player's mistakes in plain English: what it allowed and what was better.
- "Try again" from any mistake: play other moves and see how they hold up, with Stockfish replying.
- Opens on the most recent game that wasn't abandoned; older games can be picked from a list.
- Mistakes made inside a known opening line feed into the reviews.
- Labels follow the same idea as Chess.com's but won't match exactly: their formula isn't public.
