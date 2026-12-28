// Turns the opening data files into lines and positions the exercises can use.
import { Chess } from 'chess.js'

export type Side = 'white' | 'black'

export interface MoveData {
  san: string
  /** Why this move is played. Required for the learner's moves, optional for the opponent's. */
  why?: string
  /** A nudge shown before the learner has played the move. Must not give the move away. */
  hint?: string
  /** Hand-written explanations for tempting wrong moves in this position. */
  mistakes?: Record<string, string>
}

export interface LineData {
  id: string
  name: string
  summary: string
  /** How often the opponent heads this way, relative to the other lines. */
  weight: number
  /** Share the first `afterPly` half-moves with another line instead of repeating them. */
  branch?: { from: string; afterPly: number }
  moves: MoveData[]
  plan: string[]
}

export interface OpeningData {
  id: string
  name: string
  side: Side
  tagline: string
  lines: LineData[]
}

export interface Step extends MoveData {
  /** Position before the move. */
  fen: string
  key: string
  fenAfter: string
  from: string
  to: string
  mine: boolean
}

export interface Line extends Omit<LineData, 'moves' | 'branch'> {
  steps: Step[]
  /** Id of the opening this line belongs to, and the side the learner plays. */
  opening: string
  side: Side
  /** Number of half-moves shared with the line this one branches from. */
  sharedPlies: number
}

export interface Opening extends Omit<OpeningData, 'lines'> {
  lines: Line[]
}

/** Same position = same key, whatever the move order that led there. */
export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

/** Progress is saved under this name. */
export const cardId = (side: Side, key: string) => `${side}|${key}`

export function buildOpening(data: OpeningData): Opening {
  const raw = new Map<string, MoveData[]>()
  const lines = data.lines.map((line): Line => {
    let prefix: MoveData[] = []
    if (line.branch) {
      const parent = raw.get(line.branch.from)
      if (!parent) throw new Error(`${line.id}: branches from unknown line "${line.branch.from}"`)
      if (line.branch.afterPly > parent.length) throw new Error(`${line.id}: branches after the end of its parent`)
      prefix = parent.slice(0, line.branch.afterPly)
    }
    const moves = [...prefix, ...line.moves]
    raw.set(line.id, moves)

    const chess = new Chess()
    const steps = moves.map((m, i): Step => {
      const fen = chess.fen()
      const mine = (chess.turn() === 'w') === (data.side === 'white')
      let played
      try {
        played = chess.move(m.san, { strict: true })
      } catch {
        throw new Error(`${line.id}: illegal move ${m.san} at half-move ${i + 1}`)
      }
      if (played.san !== m.san) throw new Error(`${line.id}: write ${played.san}, not ${m.san}`)
      return { ...m, fen, key: positionKey(fen), fenAfter: chess.fen(), from: played.from, to: played.to, mine }
    })
    const { branch: _b, moves: _m, ...rest } = line
    return { ...rest, opening: data.id, side: data.side, steps, sharedPlies: prefix.length }
  })
  return { ...data, lines }
}

/** "3. Bc4" or "3… Bc5" */
export function moveLabel(step: Pick<Step, 'fen' | 'san'>) {
  const f = step.fen.split(' ')
  return `${f[5]}${f[1] === 'w' ? '.' : '…'} ${step.san}`
}
