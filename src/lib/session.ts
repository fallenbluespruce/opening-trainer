// A timed session: due reviews first, then a few new moves, then practice until the time is up.
import { whyCard, type Line, type Opening } from './book.ts'
import { Practice, pickLeastPlayed, punishRound, whyRounds, type Rng, type Round } from './practice.ts'
import { isDue, type Cards } from './schedule.ts'

/** New moves taught in one go. */
export const CHUNK = 4
/** New moves before the session switches to practice. */
export const NEW_LIMIT: Record<number, number> = { 5: 4, 10: 8, 20: 12 }
/** Not-yet-seen Punish positions and Why questions per session. */
export const EXTRAS: Record<number, { punish: number; why: number }> = { 5: { punish: 1, why: 2 }, 10: { punish: 3, why: 4 }, 20: { punish: 5, why: 6 } }
/** Extra rounds per session for positions that went wrong in real games. */
const FOCUS_LIMIT = 4
/** A pause longer than this doesn't use up session time. */
const LONGEST_PAUSE = 30_000
/** Don't start teaching with less time than this left. */
const TEACHING_TIME = 90_000

/** Don't start another round with less time than this left. */
const LAST_ROUND = 15_000

interface Options {
  /** The unlocked openings, in learning order. */
  openings: Opening[]
  cards: () => Cards
  minutes: number
  /** Lines and Punish positions above this level aren't introduced yet. */
  level?: number
  /** Positions that went wrong in real games: they come first. */
  focus?: () => Record<string, number>
  /** How often each line came up in real games: "<opening>/<line>". */
  played?: Record<string, number>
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
  private lines: Line[]
  private punish: Line[]
  private questions: Round[]
  private left: { punish: number; why: number }
  private focusLeft = FOCUS_LIMIT
  private lastWasExtra = false
  private taughtBy = new Map<string, number>()

  constructor(private o: Options) {
    super()
    this.rng = o.rng ?? Math.random
    this.now = o.now ?? Date.now
    this.limit = NEW_LIMIT[o.minutes] ?? o.minutes
    this.left = { ...(EXTRAS[o.minutes] ?? EXTRAS[10]) }
    // Lines that come up in real games are practiced more.
    this.lines = o.openings.flatMap((x) => x.lines.map((l) => ({ ...l, weight: l.weight + 10 * (o.played?.[`${l.opening}/${l.id}`] ?? 0) })))
    this.punish = o.openings.flatMap((x) => x.punish)
    this.questions = whyRounds(this.lines)
    this.lastTouch = this.now()
    this.next()
  }

  touch() {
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
    if (this.timeLeft <= LAST_ROUND) return undefined
    // New moves are played from memory right after learning them. Teaching only starts when no review is due.
    return this.recall() ?? this.review() ?? this.extra() ?? (this.taught < this.limit ? this.teach() : undefined) ?? this.practice(false) ?? this.teach() ?? this.practice(true)
  }

  private card = (line: Line, ply: number) => this.o.cards()[line.steps[ply].card]

  private focusOn = (card: string) => this.o.focus?.()[card] ?? 0
  private allowed = (x: Line) => x.level <= (this.o.level ?? Infinity)

  /** The most urgent position (gone wrong in real games, then most overdue), together with any other due positions close by in the same line. */
  private review(): Round | undefined {
    const now = this.now()
    const due = (line: Line, ply: number) => {
      const s = line.steps[ply]
      const card = s?.mine && !this.asked.has(s.card) && this.card(line, ply)
      return !!card && (isDue(card, now) || (this.focusLeft > 0 && this.focusOn(s.card) > 0))
    }
    let first = Infinity
    let places: { line: Line; ply: number }[] = []
    for (const line of [...this.lines, ...this.punish])
      for (const ply of this.punish.includes(line) ? [line.steps.length - 1] : line.steps.keys()) {
        if (!due(line, ply)) continue
        const focus = this.focusOn(line.steps[ply].card)
        // Any focus position goes before any other: subtract more than a timestamp can be.
        const at = this.card(line, ply)!.due - focus * 1e14
        if (at < first) [first, places] = [at, []]
        if (at === first) places.push({ line, ply })
      }
    if (!places.length) return undefined
    if (first < 0) this.focusLeft--
    const line = pickLeastPlayed([...new Set(places.map((p) => p.line))], this.counts, this.rng)
    if (this.punish.includes(line)) return punishRound(line)
    let from = places.find((p) => p.line === line)!.ply
    let to = from
    for (let i = from - 2; i >= from - 4 && i >= 0; i -= 2) if (due(line, i)) from = i
    for (let i = to + 2; i <= to + 4 && i < line.steps.length; i += 2) if (due(line, i)) to = i
    return { line, start: Math.max(0, from - 1), end: to + 1, mode: 'recall', purpose: first < 0 ? 'games' : 'due' }
  }

  private recall() {
    const r = this.recallNext
    // This counts as practice, so the next practice round picks another line if there is one.
    if (r) this.counts.set(`${r.line.opening}/${r.line.id}`, (this.counts.get(`${r.line.opening}/${r.line.id}`) ?? 0) + 1)
    this.recallNext = undefined
    return r
  }

  private teach(): Round | undefined {
    if (this.timeLeft < TEACHING_TIME) return undefined
    const freshIn = (line: Line) => [...line.steps.keys()].filter((i) => line.steps[i].mine && !this.card(line, i))
    // Core lines first. With several openings open, take turns, starting with the newest.
    const playedTimes = (l: Line) => this.o.played?.[`${l.opening}/${l.id}`] ?? 0
    const open = this.o.openings
      .map((o, order) => {
        const trouble = (l: Line) => freshIn(l).reduce((sum, i) => sum + this.focusOn(l.steps[i].card), 0)
        const lines = this.lines.filter((l) => l.opening === o.id && this.allowed(l) && freshIn(l).length).sort((a, b) => trouble(b) - trouble(a) || playedTimes(b) - playedTimes(a))
        return { order, line: lines.find((l) => l.core) ?? lines[0], taught: this.taughtBy.get(o.id) ?? 0 }
      })
      .filter((x) => x.line)
      .sort((a, b) => Number(!!b.line.core) - Number(!!a.line.core) || a.taught - b.taught || b.order - a.order)
    if (!open.length) return undefined
    const { line, taught } = open[0]
    const fresh = freshIn(line)
    // Don't leave a single move over for next time.
    const plies = fresh.slice(0, fresh.length === CHUNK + 1 ? CHUNK + 1 : CHUNK)
    const start = Math.max(0, plies[0] - 1)
    const end = plies[plies.length - 1] + 1
    this.taught += plies.length
    this.taughtBy.set(line.opening, taught + plies.length)
    this.hintsNext = { line, start, end, mode: 'hints' }
    this.recallNext = { line, start: 0, end, mode: 'recall', purpose: 'again' }
    return { line, start, end, mode: 'teach' }
  }

  /** A Punish position or a Why question, in between the other rounds. */
  private extra(): Round | undefined {
    if (this.lastWasExtra) {
      this.lastWasExtra = false
      return undefined
    }
    const round = this.left.punish > this.left.why ? (this.newPunish() ?? this.question()) : (this.question() ?? this.newPunish())
    this.lastWasExtra = !!round
    return round
  }

  /** Only positions the learner can reach with moves they have been taught. */
  private newPunish(): Round | undefined {
    if (this.left.punish <= 0) return undefined
    const cards = this.o.cards()
    const taught = new Set(this.lines.flatMap((l) => l.steps.filter((s) => s.mine).map((s) => s.card)))
    const line = this.punish.find((p) => {
      const before = p.steps.slice(0, -1).filter((s) => s.mine && taught.has(s.card))
      return this.allowed(p) && !cards[p.steps[p.steps.length - 1].card] && before.length > 0 && before.every((s) => cards[s.card])
    })
    if (!line) return undefined
    this.left.punish--
    return punishRound(line)
  }

  /** About moves the learner has already recalled, not ones they have only just seen. */
  private question(): Round | undefined {
    if (this.left.why <= 0) return undefined
    const cards = this.o.cards()
    const now = this.now()
    const ready = this.questions.filter((r) => {
      const step = r.line.steps[r.start]
      const id = whyCard(step)
      return (cards[step.card]?.box ?? 0) >= 1 && !this.asked.has(id) && (!cards[id] || isDue(cards[id], now))
    })
    if (!ready.length) return undefined
    this.left.why--
    return ready[Math.floor(this.rng() * ready.length)]
  }

  /** Play a line from memory as far as it has been taught. */
  private practice(endless: boolean): Round | undefined {
    const known = this.lines.flatMap((line) => {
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
    // Not the line that was just on the board, unless it's the only one.
    const others = known.filter((k) => k.line !== this.round?.line)
    const line = pickLeastPlayed((others.length ? others : known).map((k) => k.line), this.counts, this.rng)
    return { line, start: 0, end: known.find((k) => k.line === line)!.end, mode: 'recall', purpose: 'practice' }
  }
}
