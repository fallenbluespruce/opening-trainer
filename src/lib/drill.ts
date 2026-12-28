// The drill: play lines from memory, with varied opponent replies and repeats of missed positions.
import type { Line, Step } from './book.ts'

export type Rng = () => number

/** One stretch of play: either a whole line, or a single position being repeated. */
export interface Round {
  line: Line
  start: number
  end: number
  repeat: boolean
}

export interface DrillResult {
  key: string
  step: Step
  line: Line
}

const GAP = 1 // how many full rounds to wait before repeating a missed position
const MAX_REPEATS = 2 // per position, so a tough one can’t keep a session going forever

export class Drill {
  round!: Round
  ply = 0
  done = false
  finishedLines: Line[] = []
  missed = new Map<string, DrillResult>()
  fixed = new Set<string>()
  private queue: { line: Line; ply: number; readyAt: number }[] = []
  private roundsLeft: number
  private roundsPlayed = 0
  private missedThisStep = false
  private repeats = new Map<string, number>()
  private counts = new Map<string, number>()

  constructor(private lines: Line[], rounds = 4, private rng: Rng = Math.random) {
    if (!lines.length) throw new Error('Nothing to drill')
    this.roundsLeft = rounds
    this.next()
  }

  get step(): Step | undefined {
    return this.ply < this.round.end ? this.round.line.steps[this.ply] : undefined
  }

  get roundOver() {
    return this.ply >= this.round.end
  }

  /** Rough progress from 0 to 1. */
  get progress() {
    const total = this.roundsPlayed + this.roundsLeft + this.queue.length + (this.done ? 0 : 1)
    const part = this.done ? 0 : (this.ply - this.round.start) / (this.round.end - this.round.start)
    return (this.roundsPlayed + part) / total
  }

  /** The current position was answered wrongly (or the answer was shown). */
  miss() {
    const step = this.step
    if (!step || this.missedThisStep) return
    this.missedThisStep = true
    this.missed.set(step.key, { key: step.key, step, line: this.round.line })
    this.fixed.delete(step.key)
    const times = this.repeats.get(step.key) ?? 0
    if (times < MAX_REPEATS && !this.queue.some((q) => q.line.steps[q.ply].key === step.key))
      this.queue.push({ line: this.round.line, ply: this.ply, readyAt: this.roundsPlayed + 1 + GAP })
  }

  /** The expected move is now on the board (the learner's or the opponent's). */
  advance() {
    const step = this.step
    if (!step) return
    if (step.mine && !this.missedThisStep && this.missed.has(step.key)) {
      this.fixed.add(step.key)
      // Already put right during normal play, so a separate repeat isn't needed.
      this.queue = this.queue.filter((q) => q.line.steps[q.ply].key !== step.key)
    }
    this.missedThisStep = false
    this.ply++
    if (this.roundOver && !this.round.repeat) this.finishedLines.push(this.round.line)
  }

  /** Move on to the next round. Call after `roundOver`. */
  next() {
    if (this.round) this.roundsPlayed++
    this.missedThisStep = false
    const due = this.queue.findIndex((q) => q.readyAt <= this.roundsPlayed || this.roundsLeft === 0)
    if (due >= 0) {
      const [q] = this.queue.splice(due, 1)
      const key = q.line.steps[q.ply].key
      this.repeats.set(key, (this.repeats.get(key) ?? 0) + 1)
      this.start({ line: q.line, start: q.ply, end: q.ply + 1, repeat: true })
    } else if (this.roundsLeft > 0) {
      this.roundsLeft--
      const line = this.pickLine()
      this.start({ line, start: 0, end: line.steps.length, repeat: false })
    } else {
      this.done = true
    }
  }

  private start(round: Round) {
    this.round = round
    this.ply = round.start
  }

  /** Common replies come up more, but lines not yet seen this session get priority. */
  private pickLine() {
    const least = Math.min(...this.lines.map((l) => this.counts.get(l.id) ?? 0))
    const pool = this.lines.filter((l) => (this.counts.get(l.id) ?? 0) === least)
    let r = this.rng() * pool.reduce((s, l) => s + l.weight, 0)
    const line = pool.find((l) => (r -= l.weight) < 0) ?? pool[pool.length - 1]
    this.counts.set(line.id, (this.counts.get(line.id) ?? 0) + 1)
    return line
  }
}
