import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { buildOpening, positionKey, type OpeningData } from '../src/lib/book.ts'
import { structureProblems } from '../src/lib/rules.ts'
import { SOUND_FLOOR, SOUND_LOSS } from '../src/lib/judge.ts'

const dir = new URL('../src/content/', import.meta.url)
const read = (f: string) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'))
const files = readdirSync(dir).filter((f) => f.endsWith('.json'))

describe.each(files)('%s', (file) => {
  const data: OpeningData = read(file)
  test('is complete and every move is legal', () => expect(structureProblems(data)).toEqual([]))

  test('has a current, passing Stockfish check for every recommended move', () => {
    const { positions, deep } = read(`analysis/${file}`)
    for (const line of buildOpening(data).lines)
      for (const s of line.steps.filter((s) => s.mine)) {
        expect(positions[s.key]?.[s.san], `${line.id} ${s.san}: run npm run check-content`).toBeDefined()
        expect(deep[s.key].san).toBe(s.san)
        expect(deep[s.key].bestCp - deep[s.key].cp).toBeLessThanOrEqual(SOUND_LOSS)
        expect(deep[s.key].cp).toBeGreaterThanOrEqual(SOUND_FLOOR)
      }
  })

  test('every Punish answer has been checked to win something', () => {
    const { deep } = read(`analysis/${file}`)
    for (const p of buildOpening(data).punish) {
      const s = p.steps.at(-1)!
      expect(deep[s.key], `${p.id}: run npm run check-content`).toMatchObject({ san: s.san })
      expect(deep[s.key].cp).toBeGreaterThanOrEqual(50)
      expect(deep[s.key].bestCp - deep[s.key].cp).toBeLessThanOrEqual(SOUND_LOSS)
    }
  })
})

test('openings never disagree about the same position', () => {
  const answers = new Map<string, string>()
  for (const f of files) {
    const o = buildOpening(read(f))
    for (const s of [...o.lines.flatMap((l) => l.steps.filter((s) => s.mine)), ...o.punish.map((p) => p.steps.at(-1)!)]) {
      expect(answers.get(s.card) ?? s.san, `${f}: ${s.card}`).toBe(s.san)
      answers.set(s.card, s.san)
    }
  }
})

describe('the checker catches bad content', () => {
  const base = (): OpeningData => read('italian.json')
  test('illegal moves', () => {
    const d = base()
    d.lines[0].moves[2].san = 'Nf4'
    expect(structureProblems(d)[0]).toContain('illegal move Nf4')
  })
  test('missing explanations', () => {
    const d = base()
    delete d.lines[0].moves[2].why
    expect(structureProblems(d).join()).toContain('missing explanation')
  })
  test('hints that give the move away', () => {
    const d = base()
    d.lines[0].moves[2].hint = 'Play Nf3.'
    expect(structureProblems(d).join()).toContain('gives the move away')
  })
  test('two lines recommending different moves in the same position', () => {
    const d = base()
    const copy = structuredClone(d.lines[1])
    copy.id = 'copy'
    copy.moves[1].san = 'O-O'
    copy.moves[3].san = 'd3'
    d.lines[5] = copy
    expect(structureProblems(d).join()).toContain('in the same position')
  })
})

test('positions reached by different move orders share a key', () => {
  const a = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'
  expect(positionKey(a)).toBe(positionKey(a.replace('2 3', '6 5')))
})
