// Compares real games with the lines in the app: who left them first, where, and how often.
import { Chess } from 'chess.js'
import { moveLabel, positionKey, type Line, type Opening, type Side, type Step } from './book.ts'
import type { Game } from './chesscom.ts'

export type Departure =
  /** The player had a line move and played something else. */
  | { by: 'me'; opening: string; line: Line; step: Step; played: string; ply: number }
  /** The opponent played something the app doesn't cover. */
  | { by: 'opponent'; opening: string; before: string; played: string; ply: number }
  /** The line was followed to its end. */
  | { by: 'nobody'; opening: string; line: Line; ply: number }

/** How far ahead to look for the game coming back to a known position by another move order. */
const LOOK_AHEAD = 6

interface Answer {
  step: Step
  line: Line
}

/** Every position the player has to answer in these openings. */
function answersFor(openings: Opening[], side: Side) {
  const map = new Map<string, Answer[]>()
  for (const o of openings.filter((o) => o.side === side))
    for (const line of [...o.lines, ...o.punish])
      for (const [i, step] of line.steps.entries()) {
        if (!step.mine || (o.punish.includes(line) && i < line.steps.length - 1)) continue
        const at = map.get(step.key) ?? []
        if (!at.some((a) => a.step.card === step.card)) at.push({ step, line })
        map.set(step.key, at)
      }
  return map
}

/** Returns undefined when the game has nothing to do with these openings. */
export function findDeparture(game: Game, openings: Opening[]): Departure | undefined {
  const answers = answersFor(openings, game.side)
  const chess = new Chess()
  const keys = [positionKey(chess.fen())]
  const fens = [chess.fen()]
  for (const m of game.moves.slice(0, 30)) {
    chess.move(m)
    fens.push(chess.fen())
    keys.push(positionKey(chess.fen()))
  }
  const mine = (ply: number) => (ply % 2 === 0) === (game.side === 'white')
  let last: Answer | undefined
  let covered: Line | undefined

  for (let ply = 0; ply < keys.length - 1; ply++) {
    const played = game.moves[ply]
    if (mine(ply)) {
      const options = answers.get(keys[ply])
      if (!options) continue // only reached after a known detour, see below
      const match = options.find((a) => a.step.san === played)
      if (match) {
        last = match
        continue
      }
      // Choosing another first move as White is choosing another opening, not leaving one.
      if (ply === 0) return undefined
      return { by: 'me', opening: options[0].line.opening, line: options[0].line, step: options[0].step, played, ply }
    }
    if (answers.has(keys[ply + 1])) continue
    // Was that the end of a line? Then nothing was left early.
    covered = last && openings.flatMap((o) => [...o.lines, ...o.punish]).find((l) => l.steps[l.steps.length - 1].card === last!.step.card)
    if (covered) return { by: 'nobody', opening: covered.opening, line: covered, ply }
    // The same position may still come up by another move order.
    const back = keys.findIndex((k, i) => i > ply + 1 && i <= ply + 1 + LOOK_AHEAD && mine(i) && answers.has(k))
    if (back > 0) {
      ply = back - 1
      continue
    }
    if (!last) return undefined // e.g. 1. c4, which none of the openings is about
    return { by: 'opponent', opening: last.line.opening, before: fens[ply], played, ply }
  }
  if (!last) return undefined
  return { by: 'nobody', opening: last.line.opening, line: last.line, ply: keys.length - 1 }
}

export interface MyHabit {
  step: Step
  line: Line
  count: number
  /** What was played instead, most common first. */
  played: { san: string; count: number }[]
}

export interface Gap {
  opening: string
  fen: string
  san: string
  /** The moves that lead there, e.g. "1. e4 e5 2. Nf3". */
  moves: string
  count: number
}

export interface Report {
  /** Games that belong to one of the openings. */
  games: number
  mine: MyHabit[]
  gaps: Gap[]
  /** How often each line came up: "<opening>/<line>". */
  lines: Record<string, number>
  departures: Map<string, Departure>
}

export function movesText(moves: string[]) {
  return moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ')
}

export function report(games: Game[], openings: Opening[]): Report {
  const mine = new Map<string, MyHabit>()
  const gaps = new Map<string, Gap>()
  const out: Report = { games: 0, mine: [], gaps: [], lines: {}, departures: new Map() }
  for (const game of games) {
    const d = findDeparture(game, openings)
    if (!d) continue
    out.games++
    out.departures.set(game.id, d)
    if (d.by === 'opponent') {
      const id = `${positionKey(d.before)}|${d.played}`
      const g = gaps.get(id) ?? { opening: d.opening, fen: d.before, san: d.played, moves: movesText(game.moves.slice(0, d.ply)), count: 0 }
      g.count++
      gaps.set(id, g)
      continue
    }
    const name = `${d.line.opening}/${d.line.id}`
    out.lines[name] = (out.lines[name] ?? 0) + 1
    if (d.by === 'nobody') continue
    const h = mine.get(d.step.card) ?? { step: d.step, line: d.line, count: 0, played: [] }
    h.count++
    const p = h.played.find((p) => p.san === d.played)
    if (p) p.count++
    else h.played.push({ san: d.played, count: 1 })
    mine.set(d.step.card, h)
  }
  const most = <T extends { count: number }>(list: Iterable<T>) => [...list].sort((a, b) => b.count - a.count)
  out.mine = most(mine.values()).map((h) => ({ ...h, played: most(h.played) }))
  // Once could be anything. From twice on it is worth preparing for.
  out.gaps = most(gaps.values()).filter((g) => g.count >= 2)
  return out
}

export const departureText = (d: Departure) =>
  d.by === 'nobody'
    ? `You followed ${d.line.name} as far as the game went.`
    : d.by === 'me'
      ? `You left the line: ${moveLabel({ ...d.step, san: d.played })} instead of ${d.step.san}.`
      : `Your opponent left the lines first with ${moveLabel({ fen: d.before, san: d.played })}.`
