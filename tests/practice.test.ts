import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { buildOpening } from '../src/lib/book.ts'
import { Drill, Lesson, type Practice } from '../src/lib/practice.ts'

const { lines } = buildOpening(JSON.parse(readFileSync(new URL('../src/content/italian.json', import.meta.url), 'utf8')))
const finishRound = (d: Practice) => { while (!d.roundOver) d.advance() }

test('plays every line once before repeating any', () => {
  const d = new Drill(lines, lines.length)
  while (!d.done) { finishRound(d); d.next() }
  expect(new Set(d.finishedLines.map((l) => l.id)).size).toBe(lines.length)
  expect(d.progress).toBe(1)
})

test('brings a missed position back after another line, then stops asking', () => {
  const d = new Drill([lines[0], lines[3]], 4, () => 0)
  d.advance(); d.advance(); d.advance(); d.advance()
  // Miss a move that only exists in this line.
  while (d.ply < 6) d.advance()
  const { key, card } = d.step!
  d.miss(); d.miss()
  finishRound(d); d.next()
  expect(d.round.repeat).toBeFalsy()
  finishRound(d); d.next()
  expect(d.round).toMatchObject({ repeat: true, start: 6, end: 7 })
  expect(d.step!.key).toBe(key)
  d.advance(); d.next()
  expect(d.fixed.has(card)).toBe(true)
  let repeats = 0
  while (!d.done) { if (d.round.repeat) repeats++; finishRound(d); d.next() }
  expect(repeats).toBe(0)
})

test('a miss in the only line still comes back before the session ends', () => {
  const d = new Drill([lines[0]], 1)
  d.miss()
  finishRound(d); d.next()
  expect(d.done).toBe(false)
  d.miss() // wrong again, so it returns once more
  finishRound(d); d.next()
  expect(d.round.repeat).toBe(true)
  finishRound(d); d.next()
  expect(d.done).toBe(true)
})

test('always ends, even if every answer is wrong', () => {
  const d = new Drill(lines, 6)
  let moves = 0
  while (!d.done) {
    while (!d.roundOver) { if (d.step!.mine) d.miss(); d.advance(); if (++moves > 1000) throw new Error('never ends') }
    d.next()
  }
  expect(d.missed.size).toBeGreaterThan(20)
})

test('a lesson teaches first, then replays the line with hints', () => {
  const d = new Lesson(lines[1])
  expect(d.round).toMatchObject({ mode: 'teach', start: lines[1].sharedPlies })
  d.next()
  expect(d.round).toMatchObject({ mode: 'hints', start: 0 })
  finishRound(d); d.next()
  expect(d.done).toBe(true)
})
