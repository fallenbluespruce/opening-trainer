import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { buildOpening, cardId } from '../src/lib/book.ts'
import { answer, introduce, isDue, type Cards } from '../src/lib/schedule.ts'
import { CHUNK, Session } from '../src/lib/session.ts'
import { positions, standing } from '../src/lib/stats.ts'

const { lines } = buildOpening(JSON.parse(readFileSync(new URL('../src/content/italian.json', import.meta.url), 'utf8')))
const DAY = 86_400_000

/** Plays a whole session with a pretend clock and a pretend learner, the way the play screen does. */
function run(cards: Cards, minutes: number, start: number, wrong: (key: string) => boolean = () => false, pause = 5000) {
  let now = start
  let seed = 7
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const s = new Session({ lines, cards: () => cards, minutes, now: () => now, rng })
  const log: { mode: string; line: string; start: number; end: number; repeat: boolean; dueBefore: number }[] = []
  for (let guard = 0; !s.done; guard++) {
    if (guard > 1000) throw new Error('the session never ends')
    const { mode, line, start, end, repeat } = s.round
    const dueBefore = positions(lines).filter((id) => isDue(cards[id], now)).length
    log.push({ mode, line: line.id, start, end, repeat: !!repeat, dueBefore })
    if (mode === 'teach') now += (end - start) * pause
    else
      while (!s.roundOver) {
        const step = s.step!
        now += step.mine ? pause : 600
        if (step.mine) {
          const id = cardId('white', step.key)
          if (mode === 'hints') cards[id] ??= introduce(now)
          else if (wrong(step.key)) (s.miss(), (cards[id] = answer(cards[id], 'wrong', now)))
          else cards[id] = answer(cards[id], 'right', now)
        }
        s.advance()
      }
    s.next()
  }
  return { log, s, minutes: (now - start) / 60_000 }
}
const start = new Date(2026, 11, 28, 20).getTime()

test('the first session teaches a few moves, then has them played with hints and from memory', () => {
  const { log } = run({}, 5, start)
  expect(log.slice(0, 3)).toMatchObject([
    { mode: 'teach', line: 'main', start: 0, end: 7 },
    { mode: 'hints', start: 0, end: 7 },
    { mode: 'recall', start: 0, end: 7 },
  ])
})

test.each([5, 10, 20])('a %i-minute session takes about that long', (minutes) => {
  expect(run({}, minutes, start).minutes).toBeGreaterThan(minutes - 1)
  expect(run({}, minutes, start).minutes).toBeLessThan(minutes + 2)
})

test('due reviews come before new moves, and never more than a few new moves at a time', () => {
  const cards: Cards = {}
  run(cards, 10, start)
  const { log } = run(cards, 10, start + DAY)
  expect(log[0]).toMatchObject({ mode: 'recall' })
  for (const r of log.filter((r) => r.mode === 'teach')) {
    expect(r.dueBefore).toBe(0)
    expect((r.end - r.start) / 2).toBeLessThanOrEqual(CHUNK + 1)
  }
})

test('with a big backlog, a short session is all review', () => {
  const cards: Cards = Object.fromEntries(positions(lines).map((id) => [id, { ...introduce(0), box: 2 }]))
  delete cards[positions(lines).at(-1)!]
  const { log } = run(cards, 5, start, undefined, 15_000)
  expect(log.some((r) => r.mode === 'teach')).toBe(false)
})

test('a missed position returns later in the session and is due again tomorrow', () => {
  const cards: Cards = {}
  run(cards, 10, start)
  const target = lines[0].steps[4].key
  let misses = 0
  const { log } = run(cards, 10, start + DAY, (k) => k === target && misses++ === 0)
  const repeats = log.filter((r) => r.repeat)
  expect(repeats.length + (misses > 1 ? 1 : 0)).toBeGreaterThan(0)
  expect(cards[cardId('white', target)]).toMatchObject({ box: 1, wrong: 1 })
})

test('always ends, even if every answer is wrong', () => {
  expect(run({}, 5, start, () => true).minutes).toBeLessThan(12)
})

test('getting called away does not use up the session', () => {
  let now = start
  const s = new Session({ lines, cards: () => ({}), minutes: 5, now: () => now })
  now += 3 * 3_600_000
  s.next()
  expect(s.done).toBe(false)
  expect(s.progress).toBeLessThan(0.2)
})

test('five minutes a day teaches the whole opening, and it sticks', () => {
  const cards: Cards = {}
  for (let d = 0; d < 45; d++) run(cards, 5, start + d * DAY)
  expect(standing(lines, cards)).toMatchObject({ known: 33, fresh: 0 })
})
