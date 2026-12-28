// A timed session: due reviews first, then a few new moves, then practice until the time is up.
import { cardId, type Line } from './book.ts'
import { Practice, pickLeastPlayed, type Rng, type Round } from './practice.ts'
import { isDue, type Cards } from './schedule.ts'

/** New moves taught in one go. */
export const CHUNK = 4
/** New moves before the session switches to practice. */
export const NEW_LIMIT: Record<number, number> = { 5: 4, 10: 8, 20: 12 }
/** A pause longer than this doesn't use up session time. */
const LONGEST_PAUSE = 30_000
/** Don't start teaching with less time than this left. */
const TEACHING_TIME = 60_000

interface Options {
  /** All lines of the unlocked openings, in learning order. */
  lines: Line[]
  cards: () => Cards
  minutes: number
  rng?: Rng
  now?: () => number
}

export class Session extends Practice {
  /** New moves taught in this session. */
  taught = 0
  private active = 0
  private lastTouch: number
  private hintsNext?: Round
  private recallNext?: Round
  private counts = new Map<string, number>()
  private practiceRounds = 0
  private rng: Rng
  private now: () => number
  private limit: number

  constructor(private o: Options) {
    super()
    this.rng = o.rng ?? Math.random
    this.now = o.now ?? Date.now
    this.limit = NEW_LIMIT[o.minutes] ?? o.minutes
    this.lastTouch = this.now()
    this.next()
  }

  protected touch() {
    const t = this.now()
    this.active += Math.min(Math.max(0, t - this.lastTouch), LONGEST_PAUSE)
    this.lastTouch = t
  }

  private get timeLeft() {
    return this.o.minutes * 60_000 - this.active
  }

  get progress() {
    return this.done ? 1 : Math.min(0.98, 1 - this.timeLeft / (this.o.minutes * 60_000))
  }

  /** Never leave a lesson before the learner has played the new moves. */
  protected urgent() {
    const r = this.hintsNext
    this.hintsNext = undefined
    return r
  }

  protected pick(): Round | undefined {
    if (this.timeLeft <= 0) return undefined
    return this.review() ?? this.recall() ?? (this.taught < this.limit ? this.teach() : undefined) ?? this.practice(false) ?? this.teach() ?? this.practice(true)
  }

  private card = (line: Line, ply: number) => this.o.cards()[cardId(line.side, line.steps[ply].key)]

  /** The most overdue position, together with any other due positions close by in the same line. */
  private review(): Round | undefined {
    const now = this.now()
    const due = (line: Line, ply: number) => {
      const s = line.steps[ply]
      return !!s?.mine && !this.asked.has(s.key) && isDue(this.card(line, ply), now)
    }
    let first = Infinity
    let places: { line: Line; ply: number }[] = []
    for (const line of this.o.lines)
      for (const ply of line.steps.keys()) {
        if (!due(line, ply)) continue
        const at = this.card(line, ply)!.due
        if (at < first) [first, places] = [at, []]
        if (at === first) places.push({ line, ply })
      }
    if (!places.length) return undefined
    const line = pickLeastPlayed([...new Set(places.map((p) => p.line))], this.counts, this.rng)
    let from = places.find((p) => p.line === line)!.ply
    let to = from
    for (let i = from - 2; i >= from - 4 && i >= 0; i -= 2) if (due(line, i)) from = i
    for (let i = to + 2; i <= to + 4 && i < line.steps.length; i += 2) if (due(line, i)) to = i
    return { line, start: Math.max(0, from - 1), end: to + 1, mode: 'recall' }
  }

  private recall() {
    const r = this.recallNext
    this.recallNext = undefined
    return r
  }

  private teach(): Round | undefined {
    if (this.timeLeft < TEACHING_TIME) return undefined
    for (const line of this.o.lines) {
      const fresh = [...line.steps.keys()].filter((i) => line.steps[i].mine && !this.card(line, i))
      if (!fresh.length) continue
      // Don't leave a single move over for next time.
      const plies = fresh.slice(0, fresh.length === CHUNK + 1 ? CHUNK + 1 : CHUNK)
      const start = Math.max(0, plies[0] - 1)
      const end = plies[plies.length - 1] + 1
      this.taught += plies.length
      this.hintsNext = { line, start, end, mode: 'hints' }
      this.recallNext = { line, start: 0, end, mode: 'recall' }
      return { line, start, end, mode: 'teach' }
    }
    return undefined
  }

  /** Play a line from memory as far as it has been taught. */
  private practice(endless: boolean): Round | undefined {
    const known = this.o.lines.flatMap((line) => {
      let end = 0
      for (const [i, s] of line.steps.entries()) {
        if (!s.mine) continue
        if (!this.card(line, i)) break
        end = i + 1
      }
      return end > line.sharedPlies ? [{ line, end }] : []
    })
    // Twice through each line, but don't grind a single short line while there is more to learn.
    const enough = known.length === 1 ? 1 : known.length * 2
    if (!known.length || (!endless && this.practiceRounds >= enough)) return undefined
    this.practiceRounds++
    const line = pickLeastPlayed(known.map((k) => k.line), this.counts, this.rng)
    return { line, start: 0, end: known.find((k) => k.line === line)!.end, mode: 'recall' }
  }
}
