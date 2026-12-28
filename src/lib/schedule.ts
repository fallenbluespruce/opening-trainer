// Spaced repetition, one card per position.
//
// A card moves up one box each time it is answered correctly when due, and the gap to its next
// review grows. A miss sends it back to the start, so it returns the same session and the next day.

export interface Card {
  box: number
  /** When it should next be asked, in milliseconds. */
  due: number
  right: number
  wrong: number
  last: number
}
export type Cards = Record<string, Card>
export type Grade = 'right' | 'hint' | 'wrong'

/** Days until the next review, for each box. */
export const GAPS = [0, 1, 3, 7, 16, 35, 80]
/** From this box on (a week or more between reviews) a position counts as known. */
export const KNOWN_BOX = 3

/** Start of the local day, `days` from now. Reviews become due at midnight, not at an exact hour. */
export function dayStart(now: number, days = 0) {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + days)
  return d.getTime()
}

export const isDue = (card: Card | undefined, now: number) => !!card && card.due <= now

/** A position that has just been taught: due straight away, so it gets recalled from memory. */
export const introduce = (now: number): Card => ({ box: 0, due: now, right: 0, wrong: 0, last: now })

export function answer(card: Card | undefined, grade: Grade, now: number): Card {
  const c = card ?? introduce(now)
  if (grade === 'wrong') return { ...c, box: 0, due: now, wrong: c.wrong + 1, last: now }
  const next = { ...c, right: c.right + 1, last: now }
  // Early moves come up in every line. Answering before a card is due must not inflate its gap.
  if (!isDue(c, now)) return next
  const box = grade === 'hint' ? Math.max(1, c.box) : Math.min(c.box + 1, GAPS.length - 1)
  return { ...next, box, due: dayStart(now, GAPS[box]) }
}

export const localDay = (now: number) => {
  const d = new Date(now)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Days in a row with practice, up to today. Today not being done yet doesn't break it. */
export function streak(days: string[], now: number) {
  const set = new Set(days)
  let n = 0
  for (let back = set.has(localDay(now)) ? 0 : 1; set.has(localDay(dayStart(now, -back))); back++) n++
  return n
}
