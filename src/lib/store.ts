// Progress, saved on this device only.
const KEY = 'opening-trainer'

export interface PositionStats {
  right: number
  wrong: number
  /** Time of the last attempt, in milliseconds. */
  last: number
}

export interface Progress {
  version: 1
  learned: string[] // "<opening>/<line>"
  positions: Record<string, PositionStats> // "<side>|<position key>"
}

const empty = (): Progress => ({ version: 1, learned: [], positions: {} })

/** Used when the browser refuses to store anything (e.g. some private modes). */
export let storageWorks = true

export function parseProgress(text: string | null): Progress {
  if (!text) return empty()
  try {
    const p = JSON.parse(text)
    if (p?.version !== 1 || !Array.isArray(p.learned) || typeof p.positions !== 'object' || !p.positions) return empty()
    return p
  } catch {
    return empty()
  }
}

let progress: Progress = empty()
try {
  progress = parseProgress(localStorage.getItem(KEY))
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

export const isLearned = (opening: string, line: string) => progress.learned.includes(`${opening}/${line}`)

export function markLearned(opening: string, line: string) {
  if (isLearned(opening, line)) return
  progress.learned.push(`${opening}/${line}`)
  save()
}

export function recordAttempt(side: string, key: string, right: boolean) {
  const id = `${side}|${key}`
  const s = (progress.positions[id] ??= { right: 0, wrong: 0, last: 0 })
  s[right ? 'right' : 'wrong']++
  s.last = Date.now()
  save()
}
