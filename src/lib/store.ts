// Progress, saved on this device only.
import { answer, introduce, localDay, type Card, type Cards, type Grade } from './schedule.ts'

const KEY = 'opening-trainer'

export interface Progress {
  version: 2
  /** "<side>|<position key>" */
  cards: Cards
  /** Local dates with practice, e.g. "2026-12-28". */
  days: string[]
  /** Last chosen session length. */
  minutes: number
  /** Openings that are open for practice, besides the first. */
  unlocked: string[]
  /** Training level, following the Chess.com rating: 600, 800, 1000... */
  level: number
  /** The player chose the level, so ratings don't change it. */
  levelByHand: boolean
  /** Positions that went wrong in real games, and how many extra rounds they still get. */
  focus: Record<string, number>
}

const FOCUS_MAX = 3

const empty = (): Progress => ({ version: 2, cards: {}, days: [], minutes: 5, unlocked: [], level: 600, levelByHand: false, focus: {} })
const isNumber = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
const isCard = (c: Card) => !!c && Number.isInteger(c.box) && c.box >= 0 && c.box <= 6 && [c.due, c.right, c.wrong, c.last].every(isNumber)

/** Until stage 3 the first move had one card. Now there is one for 1. e4 and one for 1. d4. */
function splitFirstMove(cards: Cards) {
  const start = 'white|rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -'
  const { [start]: first, ...rest } = cards
  return first ? { [`${start} e4`]: first, ...rest } : cards
}

/** Reads saved progress or a backup. Returns undefined if it isn't usable. */
export function readProgress(text: string): Progress | undefined {
  let p
  try {
    p = JSON.parse(text)
  } catch {
    return undefined
  }
  const isMap = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x)
  if (p?.version === 1 && isMap(p.positions)) {
    // Stage 1 only counted right and wrong answers. Everything practiced then is due for review now.
    const cards: Cards = {}
    for (const [id, s] of Object.entries<any>(p.positions)) {
      const card = { box: s?.right > s?.wrong ? 1 : 0, due: 0, right: s?.right, wrong: s?.wrong, last: s?.last }
      if (isCard(card)) cards[id] = card
    }
    return { ...empty(), cards: splitFirstMove(cards) }
  }
  if (p?.version !== 2 || !isMap(p.cards) || !Array.isArray(p.days)) return undefined
  if (!Object.values<Card>(p.cards).every(isCard) || !p.days.every((d: unknown) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d))) return undefined
  return {
    version: 2,
    cards: splitFirstMove(p.cards),
    days: p.days,
    minutes: [5, 10, 20].includes(p.minutes) ? p.minutes : 5,
    level: Number.isInteger(p.level) && p.level >= 600 && p.level <= 2000 ? p.level : 600,
    levelByHand: p.levelByHand === true,
    focus: isMap(p.focus) ? Object.fromEntries(Object.entries<any>(p.focus).filter(([, n]) => Number.isInteger(n) && n > 0 && n <= FOCUS_MAX)) : {},
    unlocked: Array.isArray(p.unlocked) ? p.unlocked.filter((x: unknown) => typeof x === 'string') : [],
  }
}

/** False when the browser refuses to store anything (e.g. some private modes). */
export let storageWorks = true
export let progress: Progress = empty()
try {
  progress = readProgress(localStorage.getItem(KEY) ?? '') ?? empty()
} catch {
  storageWorks = false
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress))
  } catch {
    storageWorks = false
  }
}

export function record(id: string, grade: Grade, now = Date.now()) {
  progress.cards[id] = answer(progress.cards[id], grade, now)
  if (grade === 'right' && progress.focus[id] && --progress.focus[id] <= 0) delete progress.focus[id]
  save()
}

export function introducePosition(id: string, now = Date.now()) {
  progress.cards[id] ??= introduce(now)
  save()
}

export function practicedToday(now = Date.now()) {
  const day = localDay(now)
  if (!progress.days.includes(day)) progress.days.push(day)
  save()
}

export function setMinutes(minutes: number) {
  progress.minutes = minutes
  save()
}

export function setLevel(level: number, byHand = progress.levelByHand) {
  progress.level = level
  progress.levelByHand = byHand
  save()
}

/** Give these positions extra practice. */
export function focusOn(list: { card: string; count: number }[]) {
  for (const { card, count } of list) progress.focus[card] = Math.min(FOCUS_MAX, (progress.focus[card] ?? 0) + count)
  save()
}

export function unlock(opening: string) {
  if (!progress.unlocked.includes(opening)) progress.unlocked.push(opening)
  save()
}

export const backup = () => JSON.stringify(progress)

/** Replaces all progress with a backup. Returns false, changing nothing, if the backup isn't valid. */
export function restore(text: string) {
  const p = readProgress(text.trim())
  if (!p) return false
  progress = p
  save()
  return true
}
