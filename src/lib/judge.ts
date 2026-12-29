// Decides what to say about a move, using Stockfish scores worked out in advance.
import { Chess } from 'chess.js'
import type { Step } from './book.ts'

/** For each position: every legal move, its score for the side to move, and the likely continuation. */
export interface Analysis {
  depth: number
  positions: Record<string, Record<string, { cp: number; pv?: string[] }>>
}

export type Verdict =
  | { kind: 'correct' }
  | { kind: 'sound' }
  | { kind: 'mistake'; /** Safe, but misses something much better. */ mild?: boolean; text: string; reply?: { from: string; to: string } }

/** Moves this close to the best move (in hundredths of a pawn) count as sound. */
export const SOUND_LOSS = 50
/** ...as long as they don't leave the player worse than this. */
export const SOUND_FLOOR = -50

export const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

/** Material balance for `color`. */
export function material(chess: Chess, color: 'w' | 'b') {
  let total = 0
  for (const row of chess.board()) for (const sq of row) if (sq) total += VALUE[sq.type] * (sq.color === color ? 1 : -1)
  return total
}

const worth = (n: number) =>
  n >= 8 ? 'your queen' : n >= 5 ? 'about a rook' : n >= 3 ? 'about a whole piece' : n === 2 ? 'two pawns’ worth' : 'a pawn'

export function judge(step: Step, san: string, analysis: Analysis): Verdict {
  if (san === step.san) return { kind: 'correct' }
  const scores = analysis.positions[step.key]
  const mine = scores?.[san]
  if (!mine) return { kind: 'mistake', text: 'That isn’t the move in this line.' }
  const best = Math.max(...Object.values(scores).map((s) => s.cp))
  const loss = best - mine.cp
  if (loss <= SOUND_LOSS && mine.cp >= SOUND_FLOOR) return { kind: 'sound' }
  return explain(step, san, mine, loss)
}

function explain(step: Step, san: string, mine: { cp: number; pv?: string[] }, loss: number): Verdict {
  const chess = new Chess(step.fen)
  const me = chess.turn()
  const them = me === 'w' ? 'Black' : 'White'
  const before = material(chess, me)
  chess.move(san)
  let reply: { from: string; to: string } | undefined
  let replySan = ''
  for (const [i, m] of (mine.pv ?? []).entries()) {
    const played = chess.move(m)
    if (i === 0) {
      reply = { from: played.from, to: played.to }
      replySan = played.san
    }
  }
  const custom = step.mistakes?.[san]
  if (custom) return { kind: 'mistake', text: custom, reply }
  if (!replySan) return { kind: 'mistake', text: `${san} gives away too much.` }

  const lost = before - material(chess, me)
  if (mine.cp >= 0 && lost < 1)
    return { kind: 'mistake', mild: true, text: `${san} is safe, but it lets a much better chance slip. ${them} can continue with ${replySan}.`, reply }

  let text: string
  if (mine.cp < -9000) text = `${san} allows a forced checkmate, starting with ${replySan}.`
  else if (lost >= 1 && loss >= 100) text = `${san} runs into ${replySan}. If both sides play well from there, you end up losing ${worth(lost)}.`
  else if (mine.cp <= -150 && before < 0 && step.san.includes('x')) text = `${them} has just taken something of yours, and ${san} doesn’t take back. You stay behind in material.`
  else if (mine.cp <= -100) text = `${san} lets ${them} take over with ${replySan}, and you’re left with the worse position.`
  else if (mine.cp < SOUND_FLOOR) text = `${san} hands ${them} the easier game after ${replySan}.`
  else text = `${san} doesn’t lose anything right away, but after ${replySan} most of your advantage is gone.`
  return { kind: 'mistake', text, reply }
}
