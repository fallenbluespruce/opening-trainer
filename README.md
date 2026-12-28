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

## Adding chess content

Each opening is one file in `src/content`. A line lists its moves with a `why` and a `hint` for
each of your moves, and ends with a `plan`. Use `branch` to share its first moves with another line.
Give at least six moves a `quiz` (one right reason, two wrong ones), and list at least five `punish`
positions: the moves up to the opponent's mistake, and the answer.
Then run `npm run check-content`. It refuses illegal moves and any recommendation Stockfish rates
more than half a pawn worse than the best move, and any Punish answer that doesn't gain a real advantage, and it saves the scores the app uses to explain mistakes.

## License

GPL-3.0-or-later, because the board (chessground) and Stockfish use it.
