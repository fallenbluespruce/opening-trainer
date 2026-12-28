// What to play next. Practice handles rounds and repeats of missed positions; Lesson, Drill and
// Session (session.ts) each decide which rounds to offer.
import type { Line, Step } from './book.ts'

export type Rng = () => number

/** A stretch of one line, from half-move `start` up to `end`. */
export interface Round {
  line: Line
  start: number
  end: number
  /** teach: step through with explanations. hints: play with hints. recall: play from memory. */
  mode: 'teach' | 'hints' | 'recall'
  repeat?: boolean
}

export interface Missed {
  step: Step
  line: Line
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
  /** Positions already asked from memory. */
  protected asked = new Set<string>()
  protected queue: { line: Line; ply: number; readyAt: number }[] = []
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
  protected touch() {}

  get step(): Step | undefined {
    return this.roundOver ? undefined : this.round.line.steps[this.ply]
  }

  get roundOver() {
    return this.ply >= this.round.end
  }

  /** The current position was answered wrongly, or the answer was shown. */
  miss() {
    this.touch()
    const step = this.step
    if (!step || this.missedThisStep) return
    this.missedThisStep = true
    this.asked.add(step.key)
    this.missed.set(step.key, { step, line: this.round.line })
    this.fixed.delete(step.key)
    const times = this.repeats.get(step.key) ?? 0
    if (times < MAX_REPEATS && !this.queue.some((q) => q.line.steps[q.ply].key === step.key))
      this.queue.push({ line: this.round.line, ply: this.ply, readyAt: this.roundsPlayed + 1 + GAP })
  }

  /** The expected move is now on the board (the learner's or the opponent's). */
  advance() {
    this.touch()
    const step = this.step
    if (!step) return
    if (step.mine && this.round.mode === 'recall') {
      this.asked.add(step.key)
      if (!this.missedThisStep && this.missed.has(step.key)) {
        this.fixed.add(step.key)
        // Put right during normal play, so a separate repeat isn't needed.
        this.queue = this.queue.filter((q) => q.line.steps[q.ply].key !== step.key)
      }
    }
    this.missedThisStep = false
    this.ply++
    if (this.roundOver && this.round.end === this.round.line.steps.length && !this.round.repeat) this.finishedLines.push(this.round.line)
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
    const [{ line, ply }] = this.queue.splice(i, 1)
    const key = line.steps[ply].key
    this.repeats.set(key, (this.repeats.get(key) ?? 0) + 1)
    return { line, start: ply, end: ply + 1, mode: 'recall', repeat: true }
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
    return { line, start: 0, end: line.steps.length, mode: 'recall' }
  }
  get progress() {
    if (this.done) return 1
    const total = this.roundsPlayed + this.roundsLeft + this.queue.length + 1
    return (this.roundsPlayed + (this.ply - this.round.start) / (this.round.end - this.round.start)) / total
  }
}
