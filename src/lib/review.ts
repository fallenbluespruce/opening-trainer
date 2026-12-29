// Labels every move of a game, the way Chess.com's Game Review does, from Stockfish scores.
import { Chess, type Move } from 'chess.js'
import { positionKey, type Opening, type Side } from './book.ts'
import type { Line } from './engine.ts'
import { material, VALUE } from './judge.ts'

export type Label = 'book' | 'great' | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'miss' | 'mistake' | 'blunder'
export const LABELS: Record<Label, { name: string; icon: string; tone: 'good' | 'warn' | 'bad' | '' }> = {
  great: { name: 'Great move', icon: '!', tone: 'good' },
  best: { name: 'Best move', icon: '★', tone: 'good' },
  excellent: { name: 'Excellent', icon: '✓', tone: 'good' },
  good: { name: 'Good', icon: '✓', tone: '' },
  book: { name: 'Opening move', icon: '≡', tone: '' },
  inaccuracy: { name: 'Inaccuracy', icon: '?!', tone: 'warn' },
  mistake: { name: 'Mistake', icon: '?', tone: 'bad' },
  miss: { name: 'Missed chance', icon: '✕', tone: 'bad' },
  blunder: { name: 'Blunder', icon: '??', tone: 'bad' },
}
export const isError = (l: Label) => l === 'mistake' || l === 'miss' || l === 'blunder'

export interface Reviewed {
  ply: number
  side: Side
  san: string
  from: string
  to: string
  fen: string
  fenAfter: string
  label: Label
  /** White's chance to win after the move, 0 to 100. */
  white: number
  /** How much winning chance the move gave away, 0 to 100. */
  loss: number
  /** Stockfish's choice, and how the game could have gone from there. */
  best: string
  bestLine: string[]
  /** The strongest answer to the move that was played. */
  reply?: { san: string; from: string; to: string }
  text: string
}

export interface Review {
  moves: Reviewed[]
  accuracy: Record<Side, number>
  counts: Record<Side, Record<Label, number>>
}

/** Chance to win (draws count half) for a score, from Lichess's published formula. */
export const winChance = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1)

/** Accuracy of one move, from the winning chance it lost. Also Lichess's formula. */
const moveAccuracy = (loss: number) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669))

/** Every position of the game, the starting one included. */
export function positionsOf(moves: string[]) {
  const chess = new Chess()
  const fens = [chess.fen()]
  for (const m of moves) {
    chess.move(m)
    fens.push(chess.fen())
  }
  return fens
}

/** The score of a finished game for the side to move, or undefined if play goes on. */
export function finished(fen: string): Line[] | undefined {
  const chess = new Chess(fen)
  if (chess.isCheckmate()) return [{ cp: -10000, pv: [] }]
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return [{ cp: 0, pv: [] }]
  return undefined
}

export function toSan(fen: string, pv: string[]) {
  const chess = new Chess(fen)
  const out: Move[] = []
  try {
    for (const m of pv) out.push(chess.move(m))
  } catch {
    // Keep what was playable.
  }
  return out
}

/** Material won by the side to move along a line, measured at the last calm moment. */
export function gain(fen: string, pv: string[]) {
  const chess = new Chess(fen)
  const me = chess.turn()
  const before = material(chess, me)
  let result = 0
  const moves = toSan(fen, pv)
  for (const [i, m] of moves.entries()) {
    chess.move(m.san)
    // Without a next move to look at, a capture may still be answered.
    const calm = !chess.isCheck() && (moves[i + 1] ? !moves[i + 1].captured : !m.captured)
    if (calm || chess.isCheckmate()) result = material(chess, me) - before
  }
  return result
}

const worth = (n: number) => (n >= 8 ? 'a queen' : n >= 5 ? 'a rook’s worth' : n >= 3 ? 'a piece' : n === 2 ? 'two pawns’ worth' : 'a pawn')
const mateIn = (cp: number) => (Math.abs(cp) > 9000 ? Math.ceil((10000 - Math.abs(cp)) / 2) || 1 : 0)
const inMoves = (n: number) => (n === 1 ? 'in one move' : `in ${n} moves`)

/** The positions and moves the app teaches count as book. */
export function bookMoves(openings: Opening[]) {
  const book = new Set<string>()
  for (const o of openings) for (const l of o.lines) for (const s of l.steps) book.add(`${s.key}|${s.san}`)
  return book
}

export interface Scores {
  before: Line[]
  after: Line[]
}

/** The label for one move. `gift` is the winning chance the other side threw away just before. */
export function labelFor(fen: string, san: string, s: Scores, { gift = 0, inBook = false, recapture = false } = {}): { label: Label; loss: number } {
  const best = winChance(s.before[0].cp)
  const now = winChance(-s.after[0].cp)
  const loss = Math.max(0, best - now)
  const move = new Chess(fen).move(san)
  const isBest = s.before[0].pv[0] === move.lan
  if (isBest) {
    const second = s.before[1]
    const gap = second ? best - winChance(second.cp) : 0
    const easy = recapture || (!!move.captured && VALUE[move.captured] >= VALUE[move.piece])
    if (inBook && gap < 10) return { label: 'book', loss: 0 }
    return { label: gap >= 15 && !easy && best < 97 ? 'great' : 'best', loss: 0 }
  }
  // Walking into a forced checkmate is serious even in a bad position, where little winning chance is left to lose.
  if (s.after[0].cp > 9000 && s.before[0].cp > -9000) return { label: loss >= 20 || s.before[0].cp > -700 ? 'blunder' : 'mistake', loss: Math.max(loss, 10) }
  if (inBook && loss < 10) return { label: 'book', loss }
  if (loss < 2) return { label: 'excellent', loss }
  if (loss < 5) return { label: 'good', loss }
  if (loss < 10) return { label: 'inaccuracy', loss }
  // The other side slipped and this didn't use it, but things are no worse than before the slip.
  if (gift >= 10 && loss <= gift + 5 && now >= 40) return { label: 'miss', loss }
  return { label: loss < 20 ? 'mistake' : 'blunder', loss }
}

function explain(fen: string, san: string, s: Scores, label: Label, mine: boolean): string {
  const chess = new Chess(fen)
  const played = chess.move(san)
  if (chess.isCheckmate()) return 'Checkmate!'
  const you = mine ? 'You' : 'Your opponent'
  const they = mine ? 'your opponent' : 'you'
  const had = mateIn(s.before[0].cp)
  const best = toSan(fen, s.before[0].pv)[0]?.san ?? ''
  const reply = toSan(chess.fen(), s.after[0].pv)[0]?.san ?? ''

  if (label === 'book') return mine ? 'A move from the lines you’re learning.' : 'A reply covered in your lines.'
  if (label === 'great') return `The only move that keeps ${mine ? 'your' : 'their'} position on track. Everything else was clearly worse.`
  if (label === 'best') return played.captured && gain(fen, s.before[0].pv) >= 1 ? `The strongest move. It wins ${worth(gain(fen, s.before[0].pv))}.` : 'The strongest move in this position.'
  if (label === 'excellent') return `Practically as good as the best move, ${best}.`
  if (label === 'good') return `A solid move. ${best} was slightly better.`

  if (s.before[0].cp > 9000 && s.after[0].cp > -9000) return `${you} had a forced checkmate ${inMoves(had)}, starting with ${best}.`
  if (s.after[0].cp > 9000) {
    const n = mateIn(s.after[0].cp)
    return n === 1 ? `This allows checkmate right away: ${reply}.` : `This lets ${they} force checkmate ${inMoves(n)}, starting with ${reply}.`
  }
  // What the other side wins now, compared with what best play would have given.
  const net = VALUE[played.captured ?? 'k'] - gain(chess.fen(), s.after[0].pv)
  const could = gain(fen, s.before[0].pv)
  if (net <= -1) return `After ${reply}, ${mine ? 'you lose' : 'your opponent loses'} ${worth(-net)}. ${best} was better.`
  if (could - net >= 1 && could >= 1) return `This misses a chance to win ${worth(could)} with ${best}.`
  if (label === 'inaccuracy') return `A little loose. ${best} was more useful, and ${reply} is now a good answer.`
  return `This gives ${they} the easier game after ${reply}. ${best} was better.`
}

/** `scores[i]` belongs to the position before move i, and the last entry to the final position. */
export function review(moves: string[], scores: Line[][], me: Side, book: Set<string>): Review {
  const fens = positionsOf(moves)
  const out: Reviewed[] = []
  const labels = Object.keys(LABELS) as Label[]
  const none = () => Object.fromEntries(labels.map((l) => [l, 0])) as Record<Label, number>
  const counts = { white: none(), black: none() }
  let theory = true
  let last: Move | undefined
  for (const [i, san] of moves.entries()) {
    const side: Side = i % 2 ? 'black' : 'white'
    const s = { before: scores[i], after: scores[i + 1] }
    const move = new Chess(fens[i]).move(san)
    theory &&= book.has(`${positionKey(fens[i])}|${san}`)
    const { label, loss } = labelFor(fens[i], san, s, { gift: out[i - 1]?.loss, inBook: theory, recapture: !!last?.captured && last.to === move.to })
    counts[side][label]++
    const reply = toSan(fens[i + 1], s.after[0].pv)[0]
    const white = winChance(side === 'white' ? -s.after[0].cp : s.after[0].cp)
    out.push({
      ply: i, side, san, from: move.from, to: move.to, fen: fens[i], fenAfter: fens[i + 1], label, white, loss,
      best: toSan(fens[i], s.before[0].pv)[0]?.san ?? san,
      bestLine: s.before[0].pv.slice(0, 8),
      reply: reply && { san: reply.san, from: reply.from, to: reply.to },
      text: explain(fens[i], san, s, label, side === me),
    })
    last = move
  }
  return { moves: out, counts, accuracy: { white: accuracy(out, 'white'), black: accuracy(out, 'black') } }
}

/** Lichess's method: moves in turbulent stretches weigh more, and big mistakes pull the total down. */
function accuracy(moves: Reviewed[], side: Side) {
  const chances = [50, ...moves.map((m) => m.white)]
  const size = Math.max(2, Math.min(8, Math.floor(moves.length / 10)))
  let sum = 0, weights = 0, inverse = 0, n = 0
  for (const m of moves) {
    if (m.side !== side) continue
    const end = Math.min(chances.length, Math.max(size, m.ply + 2))
    const window = chances.slice(Math.max(0, end - size), end)
    const mean = window.reduce((a, b) => a + b, 0) / window.length
    const spread = Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length)
    const weight = Math.max(0.5, Math.min(12, spread))
    const a = moveAccuracy(m.loss)
    sum += a * weight
    weights += weight
    inverse += 1 / Math.max(a, 1)
    n++
  }
  return n ? Math.round((sum / weights + n / inverse) / 2) : 0
}
