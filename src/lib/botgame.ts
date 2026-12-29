// A practice game against the bot: the position it starts from, and saving it when life interrupts.
import { Chess } from 'chess.js'
import type { Line, Opening, Side } from './book.ts'
import type { Game } from './chesscom.ts'
import type { Practice } from './practice.ts'
import type { Cards } from './schedule.ts'

export interface BotGame {
  /** "<opening>/<line>" */
  line: string
  side: Side
  /** Every move, the opening included. */
  moves: string[]
  /** How many of them came from the line. */
  from: number
  level: number
}

/** How far a line has been taught, in half-moves, ending on the learner's own move. */
export function taughtTo(line: Line, cards: Cards) {
  let end = 0
  for (const [i, s] of line.steps.entries()) {
    if (!s.mine) continue
    if (!cards[s.card]) break
    end = i + 1
  }
  return end
}

/** The line to play on from: the last one just completed, or else the one known furthest. */
export function lineToPlay(lines: Line[], cards: Cards, practice?: Pick<Practice, 'finishedLines'>): Line | undefined {
  const done = practice?.finishedLines.at(-1)
  if (done) return lines.find((l) => l.id === done.id && l.opening === done.opening) ?? done
  const known = lines.map((line) => ({ line, end: taughtTo(line, cards) })).filter((k) => k.end >= 5)
  return known.sort((a, b) => b.end / b.line.steps.length - a.end / a.line.steps.length)[0]?.line
}

/** Start where the learner's knowledge of the line ends, or at its end if it's all new. */
export function newGame(line: Line, cards: Cards, level: number): BotGame {
  const from = taughtTo(line, cards) || line.steps.length
  return { line: `${line.opening}/${line.id}`, side: line.side, moves: line.steps.slice(0, from).map((s) => s.san), from, level }
}

export function replay(moves: string[]) {
  const chess = new Chess()
  for (const m of moves) chess.move(m)
  return chess
}

export const findLine = (name: string, openings: Record<string, Opening>) => {
  const [o, id] = name.split('/')
  return openings[o]?.lines.find((l) => l.id === id)
}

/** What happened, from the learner's side. */
export function outcome(g: BotGame): { result: Game['outcome']; how: string } {
  const c = replay(g.moves)
  if (c.isCheckmate()) {
    const won = (c.turn() === 'w') !== (g.side === 'white')
    return won ? { result: 'win', how: 'Checkmate. Well played!' } : { result: 'loss', how: 'You were checkmated.' }
  }
  if (c.isStalemate()) return { result: 'draw', how: 'Stalemate: the player to move has no legal move, so it’s a draw.' }
  if (c.isInsufficientMaterial()) return { result: 'draw', how: 'Neither side has enough pieces left to checkmate.' }
  if (c.isThreefoldRepetition()) return { result: 'draw', how: 'The same position came up three times.' }
  if (c.isDraw()) return { result: 'draw', how: 'Fifty moves without a capture or a pawn move.' }
  return { result: 'unfinished', how: '' }
}

/** The game in the form the review uses. */
export const asGame = (g: BotGame): Game => ({
  id: `bot:${g.moves.join(' ')}`, url: '', side: g.side, end: Date.now(), timeClass: '', rated: false, rating: NaN,
  opponent: { name: 'the practice bot', rating: g.level }, result: '', outcome: outcome(g).result, moves: g.moves,
})

const KEY = 'opening-trainer-bot'

export function readGame(text: string | null): BotGame | undefined {
  try {
    const g = JSON.parse(text ?? '')
    if (typeof g.line !== 'string' || !['white', 'black'].includes(g.side) || !Array.isArray(g.moves) || !Number.isInteger(g.from) || !Number.isFinite(g.level)) return undefined
    if (g.from < 1 || g.from > g.moves.length) return undefined
    return replay(g.moves).isGameOver() ? undefined : g
  } catch {
    return undefined
  }
}

let kept: BotGame | undefined
try {
  kept = readGame(localStorage.getItem(KEY))
} catch {
  // No storage: an interrupted game lasts until the app is closed.
}
export const savedGame = () => kept
export function keepGame(g: BotGame | undefined) {
  kept = g
  try {
    if (g) localStorage.setItem(KEY, JSON.stringify(g))
    else localStorage.removeItem(KEY)
  } catch {
    // Same as above.
  }
}
