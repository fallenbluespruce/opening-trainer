// A practice opponent weaker than Stockfish can go by itself. Stockfish scores every move, and the
// bot then picks one the way a player of the given level might: usually sensible, sometimes careless.
import { Chess, type Move } from 'chess.js'
import type { Line } from './engine.ts'
import { VALUE } from './judge.ts'
import type { Rng } from './practice.ts'
import { winChance } from './review.ts'

/** How the bot asks Stockfish: every move, but not deeply. */
export const BOT_SEARCH = { depth: 8, ms: 700, lines: 60 }

export interface Skill {
  /** How often a move is played without checking what it allows. */
  careless: number
  /** How loosely it picks between decent moves, in percent of winning chance. */
  spread: number
  /** How often it notices a checkmate in one. */
  seesMate: number
}

/** Tuned at 600 against real games (scripts/calibrate-bot.ts). Higher levels are an estimate. */
export function skill(level: number): Skill {
  const up = Math.max(0, level - 600) / 200
  return { careless: 0.35 * 0.78 ** up, spread: 4.5 * 0.85 ** up, seesMate: Math.min(1, 0.65 + 0.1 * up) }
}

/** How natural a move looks to someone who doesn't check the consequences. */
function appeal(m: Move, last?: { to: string }) {
  let a = 1
  if (m.captured) a += 1.5 + VALUE[m.captured] / 3
  if (m.captured && m.to === last?.to) a += 3 // taking back is a reflex
  if (m.san.includes('+')) a += 1.5
  if (m.san.startsWith('O-O')) a += 2
  if ('nb'.includes(m.piece) && '18'.includes(m.from[1])) a += 1.5 // bringing out a piece
  if (m.piece === 'k' && !m.san.startsWith('O-O')) a *= 0.4
  // Even beginners rarely put a big piece where a pawn takes it, or trade a queen for a pawn.
  if (m.captured && VALUE[m.piece] - VALUE[m.captured] >= 4) a *= 0.35
  return a
}

function pick<T>(list: T[], weight: (x: T) => number, rng: Rng): T {
  const w = list.map(weight)
  let r = rng() * w.reduce((a, b) => a + b, 0)
  for (const [i, x] of list.entries()) if ((r -= w[i]) <= 0) return x
  return list[list.length - 1]
}

/** Picks a move from Stockfish's scores (best first, for the side to move). */
export function chooseMove(fen: string, scores: Line[], s: Skill, rng: Rng, last?: { to: string }): Move {
  const legal = new Chess(fen).moves({ verbose: true })
  const known = new Map(scores.map((l) => [l.pv[0], l.cp]))
  const moves = legal.filter((m) => known.has(m.lan)).map((m) => ({ m, cp: known.get(m.lan)! }))
  if (!moves.length) return pick(legal, (m) => appeal(m, last), rng)

  const mates = moves.filter((x) => x.m.san.endsWith('#'))
  if (mates.length && rng() < s.seesMate) return mates[0].m
  const pool = mates.length && moves.length > mates.length ? moves.filter((x) => !mates.includes(x)) : moves

  const best = Math.max(...pool.map((x) => winChance(x.cp)))
  const loss = (cp: number) => best - winChance(cp)
  if (rng() < s.careless) return pick(pool, (x) => appeal(x.m, last) * Math.exp(-loss(x.cp) / 30), rng).m
  return pick(pool, (x) => appeal(x.m, last) ** 0.5 * Math.exp(-loss(x.cp) / s.spread), rng).m
}
