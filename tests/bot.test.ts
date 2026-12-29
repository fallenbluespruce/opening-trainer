import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Chess } from 'chess.js'
import { Engine } from '../scripts/engine.ts'
import { buildOpening } from '../src/lib/book.ts'
import { BOT_SEARCH, chooseMove, skill } from '../src/lib/bot.ts'
import { asGame, findLine, lineToPlay, newGame, outcome, readGame, replay, taughtTo } from '../src/lib/botgame.ts'
import { winChance } from '../src/lib/review.ts'
import { introduce, type Cards } from '../src/lib/schedule.ts'

const italian = buildOpening(JSON.parse(readFileSync(new URL('../src/content/italian.json', import.meta.url), 'utf8')))
const main = italian.lines[0]
/** The same "random" numbers every time, so a failure can be repeated. */
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

describe('the bot', () => {
  const e = new Engine()
  beforeAll(() => e.start())
  afterAll(() => e.stop())
  const scores = (fen: string) => e.analyse(fen, { depth: BOT_SEARCH.depth, multipv: BOT_SEARCH.lines })

  test('always plays a legal move, all the way through a game', async () => {
    const c = replay(main.steps.map((s) => s.san))
    const rng = seeded(7)
    let last
    while (!c.isGameOver() && c.history().length < 90) last = c.move(chooseMove(c.fen(), await scores(c.fen()), skill(600), rng, last).san)
    expect(c.history().length).toBeGreaterThan(main.steps.length + 5)
  }, 30_000)

  test('gives away less at every higher level', async () => {
    const fens = [16, 12, 9].map((n) => { const c = new Chess(); italian.lines[1].steps.slice(0, n).forEach((s) => c.move(s.san)); return c.fen() })
    const all: { f: string; s: Awaited<ReturnType<typeof scores>> }[] = []
    for (const f of fens) all.push({ f, s: await scores(f) })
    const loss = (level: number) => {
      const rng = seeded(11)
      let sum = 0
      for (const { f, s } of all) for (let i = 0; i < 400; i++) {
        const m = chooseMove(f, s, skill(level), rng)
        sum += winChance(s[0].cp) - winChance(s.find((x) => x.pv[0] === m.lan)!.cp)
      }
      return sum / (400 * all.length)
    }
    const [a, b, c] = [600, 1000, 1600].map(loss)
    expect(a).toBeGreaterThan(b)
    expect(b).toBeGreaterThan(c)
    expect(a).toBeGreaterThan(3) // clearly weaker than Stockfish
    expect(a).toBeLessThan(15) // but not random
  }, 20_000)

  test('sees most checkmates in one, but not all', async () => {
    const c = new Chess()
    for (const m of ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6']) c.move(m)
    const s = await scores(c.fen())
    const rng = seeded(3)
    const found = Array.from({ length: 1000 }, () => chooseMove(c.fen(), s, skill(600), rng).san).filter((m) => m === 'Qxf7#').length
    expect(found).toBeGreaterThan(550)
    expect(found).toBeLessThan(800)
  })

  test('still moves when Stockfish gives nothing usable', () => {
    expect(new Chess().moves()).toContain(chooseMove(new Chess().fen(), [], skill(600), seeded(1)).san)
  })
})

describe('where a game starts', () => {
  const learned = (n: number): Cards => Object.fromEntries(main.steps.slice(0, n).filter((s) => s.mine).map((s) => [s.card, introduce(0)]))
  test('at the end of a finished line, with the bot to move', () => {
    const g = newGame(main, learned(99), 800)
    expect(g).toMatchObject({ line: 'italian/main', side: 'white', from: main.steps.length, level: 800 })
    expect(replay(g.moves).turn()).toBe('b')
    expect(findLine(g.line, { italian })).toBe(main)
  })
  test('where a half-learned line stops', () => {
    expect(taughtTo(main, learned(7))).toBe(7)
    expect(newGame(main, learned(7), 600).moves).toEqual(main.steps.slice(0, 7).map((s) => s.san))
  })
  test('the line just completed is offered first, and nothing to a complete beginner', () => {
    expect(lineToPlay(italian.lines, learned(99), { finishedLines: [main, italian.lines[2]] })).toBe(italian.lines[2])
    expect(lineToPlay(italian.lines, learned(99), { finishedLines: [] })).toBe(main)
    expect(lineToPlay(italian.lines, {}, { finishedLines: [] })).toBeUndefined()
  })
})

test('results are told from the learner’s side', () => {
  const g = (moves: string, side: 'white' | 'black') => ({ line: 'italian/main', side, moves: moves.split(' '), from: 1, level: 600 })
  const mate = 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'
  expect(outcome(g(mate, 'white')).result).toBe('win')
  expect(outcome(g(mate, 'black')).result).toBe('loss')
  expect(outcome(g('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8', 'white')).result).toBe('draw')
  expect(outcome(g('e4 e5', 'white')).result).toBe('unfinished')
  expect(asGame(g(mate, 'white'))).toMatchObject({ outcome: 'win', side: 'white', opponent: { rating: 600 } })
})

test('an interrupted game can be picked up, a finished or damaged one is dropped', () => {
  const g = { line: 'italian/main', side: 'white', moves: ['e4', 'e5', 'Nf3', 'Nc6'], from: 3, level: 600 }
  expect(readGame(JSON.stringify(g))).toEqual(g)
  for (const bad of [null, '', '{}', 'null', JSON.stringify({ ...g, moves: ['e4', 'Ke4', 'x'] }), JSON.stringify({ ...g, from: 9 }), JSON.stringify({ ...g, moves: 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'.split(' ') })])
    expect(readGame(bad)).toBeUndefined()
})
