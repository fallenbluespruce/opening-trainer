// Runs Stockfish over a game and remembers the scores, so a game is analysed only once.
import type { Line } from './engine.ts'
import { engine } from './engine.ts'
import { finished, positionsOf } from './review.ts'
import type { Game } from './chesscom.ts'

const KEY = 'opening-trainer-reviews'
const KEEP = 15
type Saved = { id: string; scores: Line[][] }[]

export function readSaved(text: string | null): Saved {
  try {
    const list = JSON.parse(text ?? '')
    const line = (l: any) => Number.isFinite(l?.cp) && Array.isArray(l.pv)
    if (Array.isArray(list)) return list.filter((r) => typeof r?.id === 'string' && Array.isArray(r.scores) && r.scores.every((s: any) => Array.isArray(s) && s.length && s.every(line)))
  } catch {
    // Damaged or missing: a game can always be analysed again.
  }
  return []
}

let saved: Saved = []
try {
  saved = readSaved(localStorage.getItem(KEY))
} catch {
  // No storage: reviews last until the app is closed.
}

export const isReviewed = (g: Game) => saved.some((s) => s.id === g.id && s.scores.length === g.moves.length + 1)

/** The scores for every position. Returns undefined when stopped. */
export async function analyseGame(game: Game, progress: (done: number, total: number) => void, stopped: () => boolean): Promise<Line[][] | undefined> {
  const known = saved.find((s) => s.id === game.id)
  if (known && known.scores.length === game.moves.length + 1) return known.scores
  const fens = positionsOf(game.moves)
  const scores: Line[][] = []
  for (const fen of fens) {
    const s = finished(fen) ?? (await engine().analyse(fen))
    if (stopped()) return undefined
    if (!s.length) throw new Error('No result from Stockfish')
    scores.push(s)
    progress(scores.length, fens.length)
  }
  saved = [{ id: game.id, scores }, ...saved.filter((s) => s.id !== game.id)].slice(0, KEEP)
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // Full or unavailable: this review still works now.
  }
  return scores
}
