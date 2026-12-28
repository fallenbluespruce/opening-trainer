// Imported games, kept on this device apart from the progress so a problem here can't harm it.
import type { Opening } from './book.ts'
import { fetchGames, type Fetch, type Game } from './chesscom.ts'
import { report } from './deviations.ts'
import { mainRatings, settledLevel } from './level.ts'
import { focusOn, progress, setLevel } from './store.ts'

const KEY = 'opening-trainer-games'
const KEEP = 300
const CHECK_EVERY = 6 * 3_600_000

export interface Library {
  username: string
  games: Game[]
  /** Time of the last successful import. */
  checked: number
}

export function readLibrary(text: string | null): Library {
  try {
    const l = JSON.parse(text ?? '')
    const ok = typeof l?.username === 'string' && Number.isFinite(l.checked) && Array.isArray(l.games)
    if (ok && l.games.every((g: any) => typeof g?.id === 'string' && Array.isArray(g.moves) && Number.isFinite(g.end))) return l
  } catch {
    // Damaged or missing: games can always be imported again.
  }
  return { username: '', games: [], checked: 0 }
}

export let library: Library = readLibrary(null)
try {
  library = readLibrary(localStorage.getItem(KEY))
} catch {
  // Storage isn't available; the import still works until the app is closed.
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(library))
  } catch {
    // Same as above.
  }
}

/** Adds newly fetched games to the ones already here, newest first, without duplicates. */
export function mergeGames(old: Game[], fetched: Game[]) {
  const known = new Set(old.map((g) => g.id))
  const fresh = fetched.filter((g) => !known.has(g.id))
  return { fresh, all: [...fresh, ...old].sort((a, b) => b.end - a.end).slice(0, KEEP) }
}

export interface ImportResult {
  added: number
  levelBefore: number
  level: number
}

export async function importGames(username: string, openings: Opening[], get?: Fetch): Promise<ImportResult> {
  const same = username.toLowerCase() === library.username.toLowerCase()
  const fetched = await fetchGames(username, get)
  const { fresh, all } = mergeGames(same ? library.games : [], fetched)
  library = { username, games: all, checked: Date.now() }
  save()
  // Only new games add practice, so importing twice doesn't count anything double.
  focusOn(report(fresh, openings).mine.map((h) => ({ card: h.step.card, count: h.count })))
  const levelBefore = progress.level
  if (!progress.levelByHand) setLevel(settledLevel(mainRatings(all).ratings, levelBefore))
  return { added: fresh.length, levelBefore, level: progress.level }
}

export function forgetGames() {
  library = readLibrary(null)
  save()
}

/** Back to following the rating after a level was chosen by hand. */
export const followRating = () => setLevel(settledLevel(mainRatings(library.games).ratings, progress.level), false)

/** Look for new games now and then, quietly. Failing is fine: the app works without. */
export async function refreshQuietly(openings: Opening[]) {
  if (!library.username || !navigator.onLine || Date.now() - library.checked < CHECK_EVERY) return undefined
  try {
    return await importGames(library.username, openings)
  } catch {
    return undefined
  }
}
