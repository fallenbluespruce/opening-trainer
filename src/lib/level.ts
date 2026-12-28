// Turns Chess.com ratings into a training level: 600, 800, 1000...
import type { Game } from './chesscom.ts'

export const BAND = 200
export const LOWEST = 600
export const HIGHEST = 2000
/** How many recent games decide the level. */
const RECENT = 10

const band = (rating: number) => Math.min(HIGHEST, Math.max(LOWEST, Math.floor(rating / BAND) * BAND))
const median = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor((n.length - 1) / 2)]

/** The time control the player plays most, among rated games. Ratings differ per time control. */
export function mainRatings(games: Game[]) {
  const rated = games.filter((g) => g.rated && Number.isFinite(g.rating))
  const count = new Map<string, number>()
  for (const g of rated.slice(0, 50)) count.set(g.timeClass, (count.get(g.timeClass) ?? 0) + 1)
  const main = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  return { timeClass: main, ratings: rated.filter((g) => g.timeClass === main).map((g) => g.rating) }
}

/**
 * The level for these ratings (newest first). A level changes only when the typical rating over the
 * last ten games is in another band, and dropping needs a clear 50 points, so it doesn't flip-flop.
 */
export function settledLevel(ratings: number[], current: number): number {
  if (ratings.length < RECENT) return current
  const typical = median(ratings.slice(0, RECENT))
  if (band(typical) > current && band(ratings[0]) > current) return band(Math.min(typical, ratings[0]))
  if (band(typical + 50) < current && band(ratings[0] + 50) < current) return band(typical + 50)
  return current
}
