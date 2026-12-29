# Opening Trainer

A phone-first web app for learning chess openings through short, repeated exercises.
Everything runs in the browser. Progress stays on your device.

See [PLAN.md](PLAN.md) for the build stages.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the app locally |
| `npm test` | Automated tests |
| `npm run check-content` | Check all chess content: legal moves, then Stockfish. Only re-checks what changed |
| `npm run test:phone` | Play through the built app in an emulated phone (needs Playwright) |
| `npm run build` | Build the finished site into `dist` |

## How reviews work

Every position has its own card (`src/lib/schedule.ts`). Right answers move the next review out to
1, 3, 7, 16, 35 and then 80 days. A miss comes back in the same session and again the next day.
`src/lib/session.ts` builds a timed session: due reviews, then a few new moves, then practice.

## Chess.com import

`src/lib/chesscom.ts` reads public games, `deviations.ts` finds who left a line first, and `level.ts`
turns ratings into a training level. Games the player abandoned are skipped; losses on time count.
Imported games are stored on the device, separately from progress, so a failed import can't harm it.

## Game review

`src/lib/review.ts` labels moves from Stockfish scores, `engine.ts` runs the lite Stockfish build in a
worker, and `reviews.ts` remembers finished analyses. Winning chances and accuracy use Lichess's
published formulas; the label limits follow Chess.com's published ones.

## The practice bot

`src/lib/bot.ts` lets Stockfish score every move, then picks one the way a player of the chosen level
might. `node scripts/calibrate-bot.ts <username>` compares it with that player's real opponents.
At level 600 (36 games, opponents rated 583 on average) people lost 8.0% winning chance per move and
the bot 7.6%. Higher levels are an estimate and haven't been compared with real games.

## Adding chess content

Each opening is one file in `src/content`. A line lists its moves with a `why` and a `hint` for
each of your moves, and ends with a `plan`. Use `branch` to share its first moves with another line.
Give at least six moves a `quiz` (one right reason, two wrong ones), and list at least five `punish`
positions: the moves up to the opponent's mistake, and the answer.
Then run `npm run check-content`. It refuses illegal moves and any recommendation Stockfish rates
more than half a pawn worse than the best move, and any Punish answer that doesn't gain a real advantage, and it saves the scores the app uses to explain mistakes.

## License

GPL-3.0-or-later, because the board (chessground) and Stockfish use it.
