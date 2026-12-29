// What to play next. Practice handles rounds and repeats of missed positions; Lesson, Drill and
// Session (session.ts) each decide which rounds to offer.
import { whyCard, type Line, type Step } from './book.ts'

export type Rng = () => number

/** A stretch of one line, from half-move `start` up to `end`. */
export interface Round {
  line: Line
  start: number
  end: number
  /**
   * teach: step through with explanations. hints: play with hints. recall: play from memory.
   * punish: answer the opponent's mistake. why: a question about the purpose of the move at `start`.
   */
  mode: 'teach' | 'hints' | 'recall' | 'punish' | 'why'
  repeat?: boolean
  /**
   * Why a recall round comes up. again: right after learning it. due: a scheduled review.
   * games: went wrong in a real game. practice: extra repetition.
   */
  purpose?: 'again' | 'due' | 'games' | 'practice'
}

export interface Missed {
  step: Step
  line: Line
  why: boolean
}

const GAP = 1 // how many full rounds to wait before repeating a missed position
const MAX_REPEATS = 2 // per position, so a tough one can't keep a session going forever

export abstract class Practice {
  round!: Round
  ply = 0
  done = false
  missed = new Map<string, Missed>()
  fixed = new Set<string>()
  finishedLines: Line[] = []
  protected roundsPlayed = 0
  /** Positions and questions already asked from memory. */
  protected asked = new Set<string>()
  protected queue: { round: Round; id: string; readyAt: number }[] = []
  private repeats = new Map<string, number>()
  private missedThisStep = false

  /** The next round, or nothing when there is no more to offer. */
  protected abstract pick(): Round | undefined
  /** Rough progress from 0 to 1. */
  abstract get progress(): number
  /** A round that has to come before anything else. */
  protected urgent(): Round | undefined {
    return undefined
  }
  /** Called on every sign of life, for timed practice. */
  touch() {}

  get step(): Step | undefined {
    return this.roundOver ? undefined : this.round.line.steps[this.ply]
  }

  get roundOver() {
    return this.ply >= this.round.end
  }

  /** A move and the question about it are remembered separately. */
  private id(step: Step) {
    return this.round.mode === 'why' ? whyCard(step) : step.card
  }

  /** The current position was answered wrongly, or the answer was shown. */
  miss() {
    this.touch()
    const step = this.step
    if (!step || this.missedThisStep) return
    this.missedThisStep = true
    const id = this.id(step)
    const { line, mode } = this.round
    this.asked.add(id)
    this.missed.set(id, { step, line, why: mode === 'why' })
    this.fixed.delete(id)
    if ((this.repeats.get(id) ?? 0) < MAX_REPEATS && !this.queue.some((q) => q.id === id)) {
      const alone = mode === 'why' || mode === 'punish'
      const round: Round = alone ? { ...this.round, repeat: true } : { line, start: this.ply, end: this.ply + 1, mode: 'recall', repeat: true }
      this.queue.push({ round, id, readyAt: this.roundsPlayed + 1 + GAP })
    }
  }

  /** The expected move is now on the board (the learner's or the opponent's). */
  advance() {
    this.touch()
    const step = this.step
    if (!step) return
    if (step.mine && this.round.mode !== 'teach' && this.round.mode !== 'hints') {
      const id = this.id(step)
      this.asked.add(id)
      if (!this.missedThisStep && this.missed.has(id)) {
        this.fixed.add(id)
        // Put right during normal play, so a separate repeat isn't needed.
        this.queue = this.queue.filter((q) => q.id !== id)
      }
    }
    this.missedThisStep = false
    this.ply++
    if (this.roundOver && this.round.mode !== 'why' && this.round.mode !== 'punish' && this.round.end === this.round.line.steps.length && !this.round.repeat) this.finishedLines.push(this.round.line)
  }

  /** Move on to the next round. Also used to finish a teaching round. */
  next() {
    this.touch()
    if (this.round) this.roundsPlayed++
    this.missedThisStep = false
    const round = this.urgent() ?? this.takeRepeat(true) ?? this.pick() ?? this.takeRepeat(false)
    if (round) {
      this.round = round
      this.ply = round.start
    } else this.done = true
  }

  private takeRepeat(onlyReady: boolean): Round | undefined {
    const i = this.queue.findIndex((q) => !onlyReady || q.readyAt <= this.roundsPlayed)
    if (i < 0) return undefined
    const [{ round, id }] = this.queue.splice(i, 1)
    this.repeats.set(id, (this.repeats.get(id) ?? 0) + 1)
    return round
  }
}

/** Picks what has come up least so far, favoring common lines among equals. */
export function pickLeastPlayed(lines: Line[], counts: Map<string, number>, rng: Rng): Line {
  const id = (l: Line) => `${l.opening}/${l.id}`
  const least = Math.min(...lines.map((l) => counts.get(id(l)) ?? 0))
  const pool = lines.filter((l) => (counts.get(id(l)) ?? 0) === least)
  let r = rng() * pool.reduce((s, l) => s + l.weight, 0)
  const line = pool.find((l) => (r -= l.weight) < 0) ?? pool[pool.length - 1]
  counts.set(id(line), least + 1)
  return line
}

/** One line: explanations first, then a replay with hints. */
export class Lesson extends Practice {
  private rounds: Round[]
  constructor(line: Line) {
    super()
    const end = line.steps.length
    this.rounds = [
      { line, start: line.sharedPlies, end, mode: 'teach' },
      { line, start: 0, end, mode: 'hints' },
    ]
    this.next()
  }
  protected pick() {
    return this.rounds.shift()
  }
  get progress() {
    if (this.done) return 1
    if (this.round.repeat) return 0.95
    const part = (this.ply - this.round.start) / (this.round.end - this.round.start)
    return this.round.mode === 'teach' ? part * 0.5 : 0.5 + part * 0.45
  }
}

/** Whole lines from memory, with varied opponent replies. */
export class Drill extends Practice {
  private counts = new Map<string, number>()
  constructor(private lines: Line[], private roundsLeft = 4, private rng: Rng = Math.random) {
    super()
    if (!lines.length) throw new Error('Nothing to drill')
    this.next()
  }
  protected pick(): Round | undefined {
    if (this.roundsLeft === 0) return undefined
    this.roundsLeft--
    const line = pickLeastPlayed(this.lines, this.counts, this.rng)
    return { line, start: 0, end: line.steps.length, mode: 'recall', purpose: 'practice' }
  }
  get progress() {
    if (this.done) return 1
    const total = this.roundsPlayed + this.roundsLeft + this.queue.length + 1
    return (this.roundsPlayed + (this.ply - this.round.start) / (this.round.end - this.round.start)) / total
  }
}

/** Every Punish position or Why question of an opening, in random order. */
export class Quiz extends Practice {
  private rounds: Round[]
  private total: number
  constructor(rounds: Round[], rng: Rng = Math.random) {
    super()
    this.rounds = shuffle(rounds, rng)
    this.total = rounds.length
    this.next()
  }
  protected pick() {
    return this.rounds.shift()
  }
  get progress() {
    return this.done ? 1 : (this.total - this.rounds.length - 1) / this.total
  }
}

export function shuffle<T>(list: T[], rng: Rng = Math.random): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** The opponent plays the mistake, then it's the learner's turn. */
export const punishRound = (line: Line): Round => ({ line, start: line.steps.length - 2, end: line.steps.length, mode: 'punish' })

/** One question per move that has one. Lines share moves, so each is listed once. */
export function whyRounds(lines: Line[]): Round[] {
  const seen = new Set<string>()
  return lines.flatMap((line) =>
    line.steps.flatMap((s, ply): Round[] => {
      if (!s.quiz || seen.has(s.card)) return []
      seen.add(s.card)
      return [{ line, start: ply, end: ply + 1, mode: 'why' }]
    }),
  )
}
