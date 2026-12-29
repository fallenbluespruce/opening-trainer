// Talks to Stockfish running in a separate worker, so the screen never freezes.

export interface Line {
  /** Score for the side to move, in hundredths of a pawn. Checkmate in n is 10000 - n. */
  cp: number
  /** The expected moves, such as e2e4. */
  pv: string[]
}

export interface Port {
  post(command: string): void
  onLine(handler: (line: string) => void): void
  onError(handler: () => void): void
  close(): void
}

const toCp = (kind: string, n: number) => (kind === 'mate' ? (n > 0 ? 10000 - n : -10000 - n) : n)

export function workerPort(): Port {
  const worker = new Worker('./engine/stockfish-19-lite-single.js')
  return {
    post: (c) => worker.postMessage(c),
    onLine: (f) => (worker.onmessage = (e) => String(e.data).split('\n').forEach((l) => f(l.trim()))),
    onError: (f) => (worker.onerror = f),
    close: () => worker.terminate(),
  }
}

export class Engine {
  private ready: Promise<void>
  private queue: Promise<unknown>
  private handle: (line: string) => void = () => {}
  private fail: (e: Error) => void = () => {}
  private dead: Error | undefined

  constructor(private port: Port, startLimit = 30_000) {
    port.onLine((l) => this.handle(l))
    port.onError(() => this.die('Stockfish could not start.'))
    this.ready = this.until('uciok', () => port.post('uci'), undefined, startLimit)
    this.queue = this.ready
    this.queue.catch(() => {})
  }

  private die(why: string) {
    this.dead = new Error(why)
    this.fail(this.dead)
  }

  private until(end: string, begin: () => void, each?: (l: string) => void, limit?: number) {
    return new Promise<void>((resolve, reject) => {
      if (this.dead) return reject(this.dead)
      const timer = limit && setTimeout(() => this.die('Stockfish took too long to start.'), limit)
      this.fail = (e) => (clearTimeout(timer), reject(e))
      this.handle = (l) => {
        each?.(l)
        if (l.startsWith(end)) (clearTimeout(timer), resolve())
      }
      begin()
    })
  }

  /** The best moves, best first. Requests wait for each other. */
  analyse(fen: string, { depth = 14, ms = 1500, lines = 2 } = {}): Promise<Line[]> {
    const run = async () => {
      const found = new Map<number, Line>()
      await this.until(
        'bestmove',
        () => {
          this.port.post(`setoption name MultiPV value ${lines}`)
          this.port.post(`position fen ${fen}`)
          this.port.post(`go depth ${depth} movetime ${ms}`)
        },
        (l) => {
          const m = l.match(/^info depth \d+ .*?multipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*?pv (.+)$/)
          if (m) found.set(+m[1], { cp: toCp(m[2], +m[3]), pv: m[4].split(' ').slice(0, 12) })
        },
      )
      return [...found.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])
    }
    const result = this.queue.then(run)
    this.queue = result.catch(() => {})
    if (this.dead) this.queue = Promise.resolve()
    return result
  }

  close() {
    this.die('Stopped.')
    this.port.close()
  }
}

let shared: Engine | undefined
/** One engine for the whole app, started when first needed. */
export const engine = () => (shared ??= new Engine(workerPort()))
/** Frees its memory. Anything still running is dropped. */
export function releaseEngine() {
  shared?.close()
  shared = undefined
}
