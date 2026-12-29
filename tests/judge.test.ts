import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { Chess } from 'chess.js'
import { buildOpening } from '../src/lib/book.ts'
import { judge, type Analysis } from '../src/lib/judge.ts'

const read = (f: string) => JSON.parse(readFileSync(new URL(`../src/content/${f}`, import.meta.url), 'utf8'))
const opening = buildOpening(read('italian.json'))
const analysis: Analysis = read('analysis/italian.json')
const step = (line: string, san: string) => opening.lines.find((l) => l.id === line)!.steps.find((s) => s.san === san && s.mine)!

test('accepts the line move', () => expect(judge(step('main', 'Bc4'), 'Bc4', analysis).kind).toBe('correct'))
test('recognizes other good moves', () => {
  expect(judge(step('main', 'Bc4'), 'Bb5', analysis).kind).toBe('sound') // Ruy Lopez
  expect(judge(step('two-knights', 'd3'), 'Ng5', analysis).kind).toBe('sound')
})
test('uses the hand-written explanation when there is one', () => {
  const v = judge(step('nd4-trick', 'Nxd4'), 'Nxe5', analysis)
  expect(v).toMatchObject({ kind: 'mistake', reply: { from: 'd8', to: 'g5' } })
  expect(v.kind === 'mistake' && v.text).toContain('bait')
})
test('explains losing a piece', () => {
  const v = judge(step('main', 'd3'), 'Ba6', analysis)
  expect(v.kind === 'mistake' && v.text).toContain('about a whole piece')
})
test('explains forgetting to take back', () => {
  const v = judge(step('early-h6', 'Qxd4'), 'Bd2', analysis)
  expect(v.kind === 'mistake' && v.text).toContain('doesn’t take back')
})
test('only talks about taking back when something was captured', () => {
  const s = step('early-bg4', 'Qxb7')
  for (const san of new Chess(s.fen).moves()) {
    const v = judge(s, san, analysis)
    if (v.kind === 'mistake') expect(v.text).not.toContain('take back')
  }
})
test('is gentle about safe moves that miss a big chance', () => {
  expect(judge(step('early-h6', 'e5'), 'Nc3', analysis)).toMatchObject({ kind: 'mistake', mild: true })
})
test.each(['italian', 'caro-kann', 'slav', 'london'])('%s: has a verdict and a legal reply for every possible move in every position', (id) => {
  const o = buildOpening(read(`${id}.json`))
  const scores: Analysis = read(`analysis/${id}.json`)
  for (const line of [...o.lines, ...o.punish.map((p) => ({ ...p, steps: p.steps.slice(-1) }))])
    for (const s of line.steps.filter((s) => s.mine))
      for (const san of new Chess(s.fen).moves()) {
        const v = judge(s, san, scores)
        if (v.kind !== 'mistake') continue
        expect(v.reply, `${line.id} ${san}`).toBeDefined()
        expect(v.text).not.toContain('That isn’t the move')
      }
})
