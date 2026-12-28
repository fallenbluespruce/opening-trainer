// Numbers for the home screen and the session summary.
import type { Line, Opening } from './book.ts'
import { dayStart, isDue, KNOWN_BOX, type Cards } from './schedule.ts'

/** Every position the learner has to answer in these lines, once each. */
export const positions = (lines: Line[]) => [...new Set(lines.flatMap((l) => l.steps.filter((s) => s.mine).map((s) => s.card)))]

export function standing(lines: Line[], cards: Cards) {
  const all = positions(lines)
  const known = all.filter((id) => (cards[id]?.box ?? 0) >= KNOWN_BOX).length
  const started = all.filter((id) => cards[id]).length
  return { total: all.length, known, learning: started - known, fresh: all.length - started }
}

const answerCard = (p: Line) => p.steps[p.steps.length - 1].card

export const punished = (o: Opening, cards: Cards) => o.punish.filter((p) => cards[answerCard(p)]?.right).length

/** All core lines remembered over several days: time for the next opening. */
export const coreKnown = (o: Opening, cards: Cards) => positions(o.lines.filter((l) => l.core)).every((id) => (cards[id]?.box ?? 0) >= KNOWN_BOX)

export function upcoming(openings: Opening[], cards: Cards, now: number) {
  const all = new Set(openings.flatMap((o) => [...positions(o.lines), ...o.punish.map(answerCard)]))
  const mine = [...all].flatMap((id) => cards[id] ?? [])
  const waiting = mine.filter((c) => !isDue(c, now)).map((c) => c.due)
  const next = Math.min(...waiting)
  return {
    now: mine.length - waiting.length,
    tomorrow: waiting.filter((d) => d < dayStart(now, 2)).length,
    week: waiting.filter((d) => d < dayStart(now, 8)).length,
    /** Whole days until the next review, if any is waiting. */
    nextInDays: waiting.length ? Math.round((next - dayStart(now)) / 86_400_000) : undefined,
  }
}
