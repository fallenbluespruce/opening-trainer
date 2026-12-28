import { expect, test } from 'vitest'
import { answer, dayStart, GAPS, introduce, isDue, localDay, streak } from '../src/lib/schedule.ts'
import { readProgress } from '../src/lib/store.ts'

const noon = new Date(2026, 11, 28, 12).getTime()
const HOUR = 3_600_000

test('gaps between reviews keep growing while answers are right', () => {
  let now = noon
  let card = introduce(now)
  const gaps: number[] = []
  for (let i = 0; i < 8; i++) {
    card = answer(card, 'right', now)
    gaps.push(Math.round((card.due - dayStart(now)) / (24 * HOUR)))
    now = card.due + 12 * HOUR
  }
  expect(gaps).toEqual([1, 3, 7, 16, 35, 80, 80, 80])
})

test('a miss comes back right away, then the next day', () => {
  let card = { ...introduce(noon), box: 5, due: noon - HOUR }
  card = answer(card, 'wrong', noon)
  expect(isDue(card, noon)).toBe(true)
  card = answer(card, 'right', noon + 60_000)
  expect(card).toMatchObject({ box: 1, due: dayStart(noon, 1), right: 1, wrong: 1 })
})

test('answering early does not lengthen the gap', () => {
  const first = answer(introduce(noon), 'right', noon)
  const again = answer(first, 'right', noon + HOUR)
  expect(again).toMatchObject({ box: first.box, due: first.due, right: 2 })
})

test('missing early still counts as a miss', () => {
  expect(answer({ ...introduce(noon), box: 4, due: noon + 99 * HOUR }, 'wrong', noon)).toMatchObject({ box: 0, due: noon })
})

test('needing a hint keeps the gap the same', () => {
  expect(answer({ ...introduce(noon), box: 3 }, 'hint', noon)).toMatchObject({ box: 3, due: dayStart(noon, GAPS[3]) })
  expect(answer(introduce(noon), 'hint', noon)).toMatchObject({ box: 1, due: dayStart(noon, 1) })
})

test('reviews are due from the start of the day, so practicing a bit earlier than yesterday works', () => {
  const late = new Date(2026, 11, 28, 22).getTime()
  const card = answer(undefined, 'right', late)
  expect(isDue(card, new Date(2026, 11, 28, 23, 59).getTime())).toBe(false)
  expect(isDue(card, new Date(2026, 11, 29, 6).getTime())).toBe(true)
})

test('streak counts consecutive days and survives until the end of today', () => {
  expect(streak([], noon)).toBe(0)
  expect(streak(['2026-12-28'], noon)).toBe(1)
  expect(streak(['2026-12-26', '2026-12-27'], noon)).toBe(2)
  expect(streak(['2026-12-25', '2026-12-26'], noon)).toBe(0)
  expect(streak(['2026-12-25', '2026-12-27', '2026-12-28'], noon)).toBe(2)
  const jan = new Date(2027, 0, 1, 9).getTime()
  expect(streak(['2026-12-31', localDay(jan)], jan)).toBe(2)
})

test('backups: round trip, stage 1 data, and damaged files', () => {
  const p = { version: 2 as const, cards: { 'white|x': answer(undefined, 'right', noon) }, days: ['2026-12-28'], minutes: 10, unlocked: ['slav'], level: 800, levelByHand: true, focus: { 'white|x': 2 } }
  expect(readProgress(JSON.stringify(p))).toEqual(p)
  const old = readProgress(JSON.stringify({ version: 1, learned: ['italian/main'], positions: { 'white|x': { right: 3, wrong: 1, last: 5 } } }))
  expect(old?.cards['white|x']).toEqual({ box: 1, due: 0, right: 3, wrong: 1, last: 5 })
  const first = 'white|rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -'
  const stage2 = readProgress(JSON.stringify({ version: 2, cards: { [first]: introduce(noon) }, days: [], minutes: 5 }))
  expect(stage2).toMatchObject({ cards: { [`${first} e4`]: { box: 0 } }, unlocked: [] })
  for (const bad of ['', '{', 'null', '[]', '{"version":3}', '{"version":2}', '{"version":2,"cards":[],"days":[]}', '{"version":2,"cards":{"a":{}},"days":[]}', '{"version":2,"cards":{},"days":[1]}'])
    expect(readProgress(bad), bad).toBeUndefined()
})
