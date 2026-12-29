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
  /** A multiple-choice question about why this move is played. `why` is shown as the full answer. */
  quiz?: { right: string; wrong: string[] }
}

/** A position where the opponent has just gone wrong. */
export interface PunishData {
  id: string
  name: string
  level: number
  /** All moves up to and including the mistake, separated by spaces. */
  setup: string
  answer: string
  why: string
  hint: string
  mistakes?: Record<string, string>
}

export interface LineData {
  id: string
  name: string
  summary: string
  /** Chess.com rating from which this line is worth learning. */
  level: number
  /** Knowing all core lines unlocks the next opening. */
  core?: boolean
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
  punish: PunishData[]
}

export interface Step extends MoveData {
  /** Position before the move. */
  fen: string
  key: string
  /** Progress for this position is saved under this name. */
  card: string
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
  /** For a variation: the opponent's move that starts it, and the usual one, such as "3… Nf6" and "3… Bc5". */
  insteadOf?: { played: string; usual: string }
}

export interface Opening extends Omit<OpeningData, 'lines' | 'punish'> {
  lines: Line[]
  /** Punish positions, as lines whose last step is the answer. */
  punish: Line[]
}

/** Same position = same key, whatever the move order that led there. */
export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

/**
 * The learner's first move depends on the opening (1. e4 or 1. d4), so it gets its own card per move.
 * Every other position has one right answer, whichever opening it came from.
 */
export const cardId = (side: Side, key: string, san: string, ply: number) => `${side}|${key}${ply === 0 ? ` ${san}` : ''}`
export const whyCard = (step: Step) => `why|${step.card}`

function play(moves: MoveData[], side: Side, where: string) {
  const chess = new Chess()
  return moves.map((m, i): Step => {
    const fen = chess.fen()
    const mine = (chess.turn() === 'w') === (side === 'white')
    let played
    try {
      played = chess.move(m.san, { strict: true })
    } catch {
      throw new Error(`${where}: illegal move ${m.san} at half-move ${i + 1}`)
    }
    if (played.san !== m.san) throw new Error(`${where}: write ${played.san}, not ${m.san}`)
    const key = positionKey(fen)
    return { ...m, fen, key, card: cardId(side, key, m.san, i), fenAfter: chess.fen(), from: played.from, to: played.to, mine }
  })
}

export function buildOpening(data: OpeningData): Opening {
  const raw = new Map<string, MoveData[]>()
  const built = new Map<string, Line>()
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

    const steps = play(moves, data.side, line.id)
    const { branch: _b, moves: _m, ...rest } = line
    const usual = _b && built.get(_b.from)!.steps[prefix.length]
    const played = steps[prefix.length]
    const insteadOf = usual && played && !played.mine && usual.san !== played.san ? { played: moveLabel(played), usual: moveLabel(usual) } : undefined
    const out: Line = { ...rest, opening: data.id, side: data.side, steps, sharedPlies: prefix.length, insteadOf }
    built.set(line.id, out)
    return out
  })
  const punish = data.punish.map((p): Line => {
    const { setup, answer, why, hint, mistakes, ...rest } = p
    const steps = play([...setup.split(' ').map((san) => ({ san })), { san: answer, why, hint, mistakes }], data.side, p.id)
    if (!steps[steps.length - 1].mine) throw new Error(`${p.id}: the answer must be the learner's move`)
    return { ...rest, summary: '', weight: 1, plan: [], opening: data.id, side: data.side, steps, sharedPlies: 0 }
  })
  return { ...data, lines, punish }
}

/** "3. Bc4" or "3… Bc5" */
export function moveLabel(step: Pick<Step, 'fen' | 'san'>) {
  const f = step.fen.split(' ')
  return `${f[5]}${f[1] === 'w' ? '.' : '…'} ${step.san}`
}
