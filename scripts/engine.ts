// Runs Stockfish as a separate process and asks it to score moves.
import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const bin = (name: string) => fileURLToPath(new URL(`../node_modules/stockfish/bin/${name}`, import.meta.url))

export type Scored = { cp: number; pv: string[]; depth: number }

/** Mate scores become very large centipawn values, so everything can be compared as one number. */
const toCp = (kind: string, n: number) => (kind === 'mate' ? (n > 0 ? 10000 - n : -10000 - n) : n)

export class Engine {
  private proc: ChildProcess
  private buffer = ''
  private onLine: (line: string) => void = () => {}

  constructor() {
    this.proc = spawn(process.execPath, [bin('stockfish-19-single.js')], { stdio: ['pipe', 'pipe', 'ignore'] })
    this.proc.stdout!.on('data', (d) => {
      this.buffer += d
      const lines = this.buffer.split('\n')
      this.buffer = lines.pop()!
      for (const l of lines) this.onLine(l.trim())
    })
  }

  private send(cmd: string) {
    this.proc.stdin!.write(cmd + '\n')
  }

  private until(prefix: string, each: (l: string) => void = () => {}) {
    return new Promise<void>((resolve, reject) => {
      const died = () => reject(new Error('Stockfish stopped unexpectedly'))
      this.proc.once('exit', died)
      this.onLine = (l) => {
        each(l)
        if (l.startsWith(prefix)) {
          this.proc.off('exit', died)
          resolve()
        }
      }
    })
  }

  async start() {
    const ok = this.until('uciok')
    this.send('uci')
    await ok
    this.send('setoption name Hash value 64')
  }

  /** Scores from the point of view of the side to move, best first. PV moves are in UCI form (e2e4). */
  async analyse(fen: string, opts: { depth: number; multipv?: number; only?: string[] }): Promise<Scored[]> {
    this.send('ucinewgame')
    this.send(`setoption name MultiPV value ${opts.multipv ?? 1}`)
    this.send(`position fen ${fen}`)
    const found = new Map<number, Scored>()
    const done = this.until('bestmove', (l) => {
      const m = l.match(/^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*?pv (.+)$/)
      if (m) found.set(+m[2], { depth: +m[1], cp: toCp(m[3], +m[4]), pv: m[5].split(' ') })
    })
    this.send(`go depth ${opts.depth}` + (opts.only ? ` searchmoves ${opts.only.join(' ')}` : ''))
    await done
    return [...found.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])
  }

  stop() {
    this.proc.kill()
  }
}
