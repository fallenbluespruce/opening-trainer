import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { buildOpening } from '../src/lib/book.ts'
import { phase, split, uniqueAfter, whereAmI } from '../src/lib/guide.ts'
import type { Round } from '../src/lib/practice.ts'

const all = ['italian', 'caro-kann', 'slav', 'london'].map((id) => buildOpening(JSON.parse(readFileSync(new URL(`../src/content/${id}.json`, import.meta.url), 'utf8'))))
const [italian] = all
const [main, knights] = italian.lines
const round = (o: Partial<Round>): Round => ({ line: main, start: 0, end: main.steps.length, mode: 'recall', ...o })

test('every part of a lesson has its own label', () => {
  expect(phase(round({ mode: 'teach' })).label).toBe('New moves')
  expect(phase(round({ mode: 'teach', start: 7 })).label).toBe('More of this line')
  expect(phase(round({ mode: 'teach', line: knights, start: knights.sharedPlies })).label).toBe('New variation')
  expect(phase(round({ mode: 'hints' })).label).toBe('Your turn, with hints')
  expect(phase(round({ purpose: 'again' })).label).toBe('Same moves, from memory')
  expect(phase(round({ purpose: 'due' })).label).toBe('Review')
  expect(phase(round({ purpose: 'games' })).label).toBe('From your games')
  expect(phase(round({ purpose: 'practice' })).label).toBe('Repetition for practice')
  expect(phase(round({ purpose: 'practice', repeat: true })).label).toBe('Second try')
})

test('every variation says which move makes it different', () => {
  expect(split(main)).toBeUndefined()
  expect(split(knights)).toBe('3… Nf6 instead of 3… Bc5')
  for (const o of all) for (const l of o.lines.slice(1)) expect(split(l), `${o.id}/${l.id}`).toMatch(/^\d(\.|…) \S+ instead of \d(\.|…) \S+$/)
})

test('from memory, the line is named only after the opponent has shown it', () => {
  expect(uniqueAfter(knights, italian.lines)).toBe(6)
  expect(whereAmI(round({ line: knights }), 5, italian)).toBe('Italian Game')
  expect(whereAmI(round({ line: knights }), 6, italian)).toBe('Italian Game, Two Knights: 3…Nf6')
  expect(whereAmI(round({ line: main }), 5, italian)).toBe('Italian Game')
  expect(whereAmI(round({ line: knights, mode: 'teach' }), 5, italian)).toBe('Italian Game, Two Knights: 3…Nf6')
})
