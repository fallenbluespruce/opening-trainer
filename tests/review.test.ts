import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Engine as NodeEngine } from '../scripts/engine.ts'
import { buildOpening } from '../src/lib/book.ts'
import { pastedGame } from '../src/lib/chesscom.ts'
import { Engine, type Line, type Port } from '../src/lib/engine.ts'
import { bookMoves, finished, gain, labelFor, positionsOf, review, winChance } from '../src/lib/review.ts'
import { readSaved } from '../src/lib/reviews.ts'

const italian = buildOpening(JSON.parse(readFileSync(new URL('../src/content/italian.json', import.meta.url), 'utf8')))
const TRAP = 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#'.split(' ')
const START = positionsOf([])[0]

describe('labels', () => {
  const label = (best: number, played: number, o = {}, second = best - 10) =>
    labelFor(START, 'd4', { before: [{ cp: best, pv: ['e2e4'] }, { cp: second, pv: ['g1f3'] }], after: [{ cp: -played, pv: [] }] }, o).label
  test('follow the winning chance given away', () => {
    expect([20, 5, -20, -60, -120, -300].map((n) => label(20, n))).toEqual(['excellent', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'])
  })
  test('losing a piece when already winning by a mile is not a blunder', () => expect(label(1500, 1100)).toBe('excellent'))
  test('walking into checkmate is serious even in a lost position', () => {
    expect(label(-900, -9998)).toBe('mistake')
    expect(label(-300, -9998)).toBe('blunder')
    expect(label(-9990, -9998)).toBe('excellent')
  })
  test('failing to use the opponent’s slip is a missed chance', () => {
    expect(label(300, 0, { gift: 25 })).toBe('miss')
    expect(label(300, -500, { gift: 25 })).toBe('blunder')
  })
  test('best, great and opening moves', () => {
    const best = (second: number, o = {}) => labelFor(START, 'e4', { before: [{ cp: 30, pv: ['e2e4'] }, { cp: second, pv: ['g1f3'] }], after: [{ cp: -30, pv: [] }] }, o).label
    expect(best(20)).toBe('best')
    expect(best(-300)).toBe('great')
    expect(best(-300, { recapture: true })).toBe('best')
    expect(best(20, { inBook: true })).toBe('book')
  })
})

test('winning chance is even at 0 and never leaves 0 to 100', () => {
  expect(winChance(0)).toBe(50)
  expect(winChance(200) + winChance(-200)).toBeCloseTo(100)
  expect(winChance(9999)).toBeLessThanOrEqual(100)
  expect(winChance(9999)).toBeGreaterThan(99)
})

test('material is counted at calm moments, not halfway through a trade', () => {
  const fen = positionsOf('e4 d5'.split(' '))[2]
  expect(gain(fen, ['e4d5', 'd8d5', 'b1c3'])).toBe(0)
  expect(gain(fen, ['e4d5'])).toBe(0)
  expect(gain(fen, ['e4d5', 'g8f6', 'd2d4'])).toBe(1)
})

test('finished games need no engine', () => {
  expect(finished(positionsOf(TRAP).at(-1)!)).toEqual([{ cp: -10000, pv: [] }])
  expect(finished(START)).toBeUndefined()
})

describe('a real game, scored by the real engine', () => {
  const e = new NodeEngine()
  let r: ReturnType<typeof review>
  beforeAll(async () => {
    await e.start()
    const scores: Line[][] = []
    for (const fen of positionsOf(TRAP)) scores.push(finished(fen) ?? (await e.analyse(fen, { depth: 12, multipv: 2 })))
    r = review(TRAP, scores, 'white', bookMoves([italian]))
  }, 30_000)
  afterAll(() => e.stop())

  test('finds the losing moves and explains them', () => {
    expect(r.moves.slice(0, 6).map((m) => m.label)).toEqual(Array(6).fill('book'))
    const [ne5, nf7, be2] = [6, 8, 12].map((i) => r.moves[i])
    expect(ne5.loss).toBeGreaterThan(5)
    expect(['mistake', 'blunder', 'miss']).toContain(nf7.label)
    expect(['mistake', 'blunder']).toContain(be2.label)
    expect(be2.text).toBe('This allows checkmate right away: Nf3#.')
    expect(be2.best).toBe('Qe2')
    expect(r.moves[13]).toMatchObject({ label: 'best', text: 'Checkmate!', white: expect.closeTo(0, 0) })
  })
  test('accuracy: the winner was far better', () => {
    expect(r.accuracy.black).toBeGreaterThan(r.accuracy.white + 15)
    for (const a of Object.values(r.accuracy)) expect(a >= 0 && a <= 100).toBe(true)
  })
  test('every move is counted once', () => {
    expect(Object.values(r.counts.white).reduce((a, b) => a + b)).toBe(7)
    expect(Object.values(r.counts.black).reduce((a, b) => a + b)).toBe(7)
  })
})

describe('talking to the engine', () => {
  function fake() {
    let line = (_: string) => {}
    let error = () => {}
    const sent: string[] = []
    const port: Port = {
      post(c) {
        sent.push(c)
        if (c === 'uci') queueMicrotask(() => line('uciok'))
        if (c.startsWith('go')) queueMicrotask(() => ['info depth 1 seldepth 1 multipv 1 score cp 10 nodes 1 pv e2e4', 'info depth 2 multipv 2 score mate -3 nodes 9 pv a2a3 b7b5', 'info depth 2 multipv 1 score cp 35 nodes 9 pv d2d4 d7d5', 'info depth 3 multipv 1 score cp 900 lowerbound nodes 9 pv h2h4', 'bestmove d2d4'].forEach(line))
      },
      onLine: (f) => (line = f),
      onError: (f) => (error = f),
      close: () => {},
    }
    return { port, sent, crash: () => error() }
  }
  test('reads scores, mates and moves, one request at a time', async () => {
    const f = fake()
    const e = new Engine(f.port)
    const [a, b] = await Promise.all([e.analyse('A'), e.analyse('B')])
    expect(a).toEqual([{ cp: 35, pv: ['d2d4', 'd7d5'] }, { cp: -9997, pv: ['a2a3', 'b7b5'] }])
    expect(b).toEqual(a)
    expect(f.sent.filter((c) => /^(position|go)/.test(c)).map((c) => c.split(' ')[0])).toEqual(['position', 'go', 'position', 'go'])
  })
  test('a crash or a close is reported instead of waiting forever', async () => {
    const f = fake()
    const e = new Engine(f.port)
    f.crash()
    await expect(e.analyse('A')).rejects.toThrow('could not start')
    const g = new Engine(fake().port)
    const waiting = g.analyse('A')
    g.close()
    await expect(waiting).rejects.toThrow('Stopped')
  })
})

test('pasted games', () => {
  const pgn = '[Event "Live Chess"]\n[White "Me"]\n[Black "Rival"]\n[Result "0-1"]\n[BlackElo "655"]\n\n1. e4 {[%clk 0:09:59]} 1... e5 {[%clk 0:09:58]} 2. Nf3 0-1'
  expect(pastedGame(pgn, 'white')).toMatchObject({ outcome: 'loss', opponent: { name: 'Rival', rating: 655 }, moves: ['e4', 'e5', 'Nf3'] })
  expect(pastedGame('1. e4 e5 2. Nf3', 'black')).toMatchObject({ opponent: { name: 'Opponent' }, moves: ['e4', 'e5', 'Nf3'] })
  for (const bad of ['', 'hello', '1. e4 Ke4', 'https://www.chess.com/game/live/1']) expect(pastedGame(bad, 'white')).toBeUndefined()
})

test('damaged saved reviews are dropped', () => {
  const good = { id: 'a', scores: [[{ cp: 1, pv: [] }]] }
  expect(readSaved(JSON.stringify([good, { id: 'b' }, { id: 'c', scores: [[]] }, null]))).toEqual([good])
  for (const bad of [null, '', '{', '{}']) expect(readSaved(bad)).toEqual([])
})
