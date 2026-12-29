import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { buildOpening, whyCard } from '../src/lib/book.ts'
import { answer, introduce, isDue, type Cards } from '../src/lib/schedule.ts'
import { CHUNK, Session } from '../src/lib/session.ts'
import { coreKnown, positions, punished, standing } from '../src/lib/stats.ts'

const load = (id: string) => buildOpening(JSON.parse(readFileSync(new URL(`../src/content/${id}.json`, import.meta.url), 'utf8')))
const italian = load('italian')
const caro = load('caro-kann')
const { lines } = italian
const DAY = 86_400_000

/** Plays a whole session with a pretend clock and a pretend learner, the way the play screen does. */
function run(cards: Cards, minutes: number, start: number, wrong: (key: string) => boolean = () => false, pause = 5000, openings = [italian]) {
  let now = start
  let seed = 7
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const s = new Session({ openings, cards: () => cards, minutes, now: () => now, rng })
  const log: { mode: string; line: string; opening: string; start: number; end: number; repeat: boolean; dueBefore: number }[] = []
  for (let guard = 0; !s.done; guard++) {
    if (guard > 1000) throw new Error('the session never ends')
    const { mode, line, start, end, repeat } = s.round
    const dueBefore = positions(lines).filter((id) => isDue(cards[id], now)).length
    log.push({ mode, line: line.id, opening: line.opening, start, end, repeat: !!repeat, dueBefore })
    if (mode === 'teach') for (let i = start; i < end; i++) (now += pause, s.touch())
    else
      while (!s.roundOver) {
        const step = s.step!
        now += step.mine ? pause : 600
        if (step.mine) {
          const id = mode === 'why' ? whyCard(step) : step.card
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
  expect(cards[`white|${target}`]).toMatchObject({ box: 1, wrong: 1 })
})

test('always ends, even if every answer is wrong', () => {
  expect(run({}, 5, start, () => true).minutes).toBeLessThan(12)
})

test('getting called away does not use up the session', () => {
  let now = start
  const s = new Session({ openings: [italian], cards: () => ({}), minutes: 5, now: () => now })
  now += 3 * 3_600_000
  s.next()
  expect(s.done).toBe(false)
  expect(s.progress).toBeLessThan(0.2)
})

test('five minutes a day teaches the whole opening, and it sticks', () => {
  const cards: Cards = {}
  for (let d = 0; d < 45; d++) run(cards, 5, start + d * DAY)
  expect(standing(lines, cards)).toMatchObject({ known: positions(lines).length, fresh: 0 })
})

test('Punish positions and Why questions are mixed in, never two in a row', () => {
  const cards: Cards = {}
  const { log } = run(cards, 20, start)
  const extra = log.map((r) => !r.repeat && (r.mode === 'punish' || r.mode === 'why'))
  expect(log.filter((r) => r.mode === 'why').length).toBeGreaterThan(2)
  expect(log.filter((r) => r.mode === 'punish').length).toBeGreaterThan(0)
  expect(extra.some((x, i) => x && extra[i + 1])).toBe(false)
  expect(log.findIndex((r) => r.mode === 'why')).toBeGreaterThan(log.findIndex((r) => r.mode === 'recall'))
})

test('Punish positions are solved and reviewed over time', () => {
  const cards: Cards = {}
  for (let d = 0; d < 45; d++) run(cards, 5, start + d * DAY)
  expect(punished(italian, cards)).toBe(italian.punish.length)
  expect(cards[italian.punish[0].steps.at(-1)!.card].box).toBeGreaterThan(1)
})

test('knowing the core lines unlocks the next opening, and a newly opened one is taught first', () => {
  const cards: Cards = {}
  expect(coreKnown(italian, cards)).toBe(false)
  let day = 0
  while (!coreKnown(italian, cards) && day < 60) run(cards, 5, start + day++ * DAY)
  expect(day).toBeGreaterThan(4)
  expect(day).toBeLessThan(35)
  const { log } = run(cards, 10, start + day * DAY, undefined, undefined, [italian, caro])
  expect(log.find((r) => r.mode === 'teach')).toMatchObject({ opening: 'caro-kann', line: 'main', start: 0 })
})

test('positions that went wrong in real games come first, even when not due', () => {
  const cards: Cards = Object.fromEntries(positions(lines).map((id) => [id, { ...introduce(0), box: 4, due: start + 9 * DAY }]))
  const overdue = lines[0].steps[2].card
  cards[overdue].due = 0
  const target = lines[3].steps.filter((s) => s.mine).at(-1)!.card
  const s = new Session({ openings: [italian], cards: () => cards, minutes: 5, now: () => start, focus: () => ({ [target]: 2 }) })
  expect(s.round.line.steps[s.round.end - 1].card).toBe(target)
})

test('a line with trouble in real games is taught sooner, and higher levels wait', () => {
  const cards: Cards = Object.fromEntries(positions(lines.filter((l) => l.core)).map((id) => [id, { ...introduce(0), box: 4, due: start + 9 * DAY }]))
  const session = (o: object) => new Session({ openings: [italian], cards: () => cards, minutes: 5, now: () => start, rng: () => 0, ...o })
  const taught = (s: Session) => { for (let i = 0; i < 20; i++) { if (s.round.mode === 'teach') return s.round.line.id; while (!s.roundOver) s.advance(); s.next() } }
  expect(taught(session({}))).toBe('early-h6')
  expect(taught(session({ focus: () => ({ [lines[5].steps.at(-1)!.card]: 1 }) }))).toBe('nd4-trick')
  expect(taught(session({ level: 500 }))).toBeUndefined()
})

test('new moves are practiced from memory right away, and not announced as an old review', () => {
  const cards: Cards = {}
  const s = new Session({ openings: [italian], cards: () => cards, minutes: 5, now: () => start })
  const seen: string[] = []
  for (let i = 0; i < 3; i++) {
    seen.push(`${s.round.mode} ${s.round.purpose ?? ''}`.trim())
    if (s.round.mode === 'hints') for (const x of s.round.line.steps.slice(0, s.round.end)) if (x.mine) cards[x.card] = introduce(start)
    while (!s.roundOver) s.advance()
    s.next()
  }
  expect(seen).toEqual(['teach', 'hints', 'recall again'])
})

test('a line just played from memory isn’t repeated straight away once other lines are known', () => {
  const { log } = run({}, 20, start)
  const repeats = log.filter((r, i) => {
    const before = log[i - 1]
    const others = new Set(log.slice(0, i).map((x) => x.line)).size > 1
    return others && r.mode === 'recall' && before?.mode === 'recall' && before.line === r.line && r.start === 0 && before.start === 0
  })
  expect(repeats).toEqual([])
})
