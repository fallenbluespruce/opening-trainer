// Checks every opening file. Run with: npm run check-content
//
// 1. Every move is legal, and every line has the explanations and plan it needs.
// 2. Stockfish agrees that every recommended move is sound.
// 3. Stockfish agrees that every Punish position was a real mistake and that our answer gains an advantage.
// It also saves Stockfish's scores for every legal move, which the app uses to explain mistakes.
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { Chess } from 'chess.js'
import { buildOpening, moveLabel, type OpeningData, type Step } from '../src/lib/book.ts'
import { SOUND_FLOOR, SOUND_LOSS, type Analysis } from '../src/lib/judge.ts'
import { structureProblems } from '../src/lib/rules.ts'
import { Engine } from './engine.ts'

const DEPTH_ALL = 12 // every legal move
const DEPTH_BEST = 18 // recommended move against the best move
const PUNISH_MIN = 50 // a punishment must leave us at least this far ahead, and the mistake must have cost this much
const WINNING = 150 // unless we were already winning and this is the way to cash in
const dir = new URL('../src/content/', import.meta.url)
const problems: string[] = []

type Job = { step: Step; file: string; where: string; /** Position before the opponent's mistake, for Punish positions. */ before?: string }
type Deep = { best: string; bestCp: number; cp: number; /** What the opponent's mistake was worth. */ gain?: number }
type Saved = Analysis & { deep: Record<string, Deep & { san: string; depth: number }> }

const jobs: Job[] = []
const saved = new Map<string, Saved>()
const force = process.argv.includes('--fresh')

for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  const data: OpeningData = JSON.parse(readFileSync(new URL(file, dir), 'utf8'))
  const issues = structureProblems(data)
  problems.push(...issues.map((p) => `${file}: ${p}`))
  let opening
  try {
    opening = buildOpening(data)
  } catch {
    continue // already reported by structureProblems
  }
  const out = new URL(`analysis/${file}`, dir)
  const old: Saved | undefined = !force && existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : undefined
  const now: Saved = { depth: DEPTH_ALL, positions: {}, deep: {} }
  saved.set(file, now)
  const seen = new Set<string>()
  const punish = new Set(opening.punish)
  for (const line of [...opening.lines, ...opening.punish])
    for (const [ply, step] of line.steps.entries()) {
      const answer = punish.has(line)
      if (!step.mine || seen.has(step.key) || (answer && ply < line.steps.length - 1)) continue
      seen.add(step.key)
      const before = answer ? line.steps[ply - 1].fen : undefined
      const where = `${file} / ${line.id} / ${moveLabel(step)}`
      const deep = old?.deep[step.key]
      if (old?.depth === DEPTH_ALL && old.positions[step.key] && deep?.san === step.san && deep.depth === DEPTH_BEST && (!answer || deep.gain !== undefined) && Object.values(old.positions[step.key]).every((s) => !s.pv || s.pv.length)) {
        now.positions[step.key] = old.positions[step.key]
        now.deep[step.key] = deep
      }
      jobs.push({ step, file, where, before })
    }
}

const todo = jobs.filter((j) => !saved.get(j.file)!.deep[j.step.key])
console.log(`${jobs.length} positions to check, ${todo.length} need Stockfish (the rest are unchanged).`)

function toSan(fen: string, uci: string[]) {
  const c = new Chess(fen)
  return uci.map((u) => c.move(u).san)
}

function save(file: string) {
  writeFileSync(new URL(`analysis/${file}`, dir), JSON.stringify(saved.get(file)) + '\n')
}

/** Stockfish sometimes leaves out the reply to a bad move. Ask again, so the app can always show what goes wrong. */
async function fillReplies(engine: Engine, fen: string, scores: Analysis['positions'][string]) {
  let filled = 0
  for (const [san, s] of Object.entries(scores)) {
    if (!s.pv || s.pv.length) continue
    const chess = new Chess(fen)
    chess.move(san)
    if (chess.isGameOver()) continue
    const [reply] = await engine.analyse(chess.fen(), { depth: DEPTH_ALL })
    const pv = toSan(chess.fen(), reply.pv.slice(0, 6))
    let end = pv.length
    while (end > 1 && pv[end - 1].includes('x')) end--
    s.pv = pv.slice(0, end)
    filled++
  }
  return filled
}

async function run(engine: Engine, { step, file, before }: Job) {
  const legal = new Chess(step.fen).moves({ verbose: true })
  const all = await engine.analyse(step.fen, { depth: DEPTH_ALL, multipv: legal.length })
  const best = Math.max(...all.map((s) => s.cp))
  const scores: Analysis['positions'][string] = {}
  for (const s of all) {
    const pv = toSan(step.fen, s.pv.slice(0, 8))
    scores[pv[0]] = { cp: s.cp }
    if (best - s.cp > SOUND_LOSS || s.cp < SOUND_FLOOR) {
      // Stop the continuation at a quiet moment, so material isn't counted halfway through a trade.
      let end = Math.min(pv.length, 7)
      while (end > 2 && pv[end - 1].includes('x')) end--
      scores[pv[0]].pv = pv.slice(1, end)
    }
  }
  await fillReplies(engine, step.fen, scores)
  const [top] = await engine.analyse(step.fen, { depth: DEPTH_BEST })
  const [ours] = await engine.analyse(step.fen, { depth: DEPTH_BEST, only: [step.from + step.to] })
  // The opponent's best score before the mistake, seen from their side, plus ours after it.
  const gain = before ? top.cp + (await engine.analyse(before, { depth: DEPTH_BEST }))[0].cp : undefined
  const target = saved.get(file)!
  target.positions[step.key] = scores
  target.deep[step.key] = { san: step.san, depth: DEPTH_BEST, best: toSan(step.fen, [top.pv[0]])[0], bestCp: top.cp, cp: ours.cp, gain }
  save(file) // after every position, so an interrupted run can pick up where it stopped
}

const queue = [...todo]
await Promise.all(
  Array.from({ length: Math.min(availableParallelism(), queue.length) }, async () => {
    const engine = new Engine()
    await engine.start()
    for (let job; (job = queue.shift()); ) await run(engine, job)
    engine.stop()
  }),
)

const pawns = (cp: number) => (cp / 100).toFixed(2)
for (const { step, file, where, before } of jobs) {
  const { positions, deep } = saved.get(file)!
  const d = deep[step.key]
  const loss = d.bestCp - d.cp
  const bad = loss > SOUND_LOSS || d.cp < SOUND_FLOOR
  if (bad) problems.push(`${where}: Stockfish prefers ${d.best} (${pawns(d.bestCp)}) to our ${step.san} (${pawns(d.cp)})`)
  if (before) {
    if (d.cp < PUNISH_MIN) problems.push(`${where}: ${step.san} doesn't gain a real advantage (${pawns(d.cp)})`)
    else if (d.gain! < PUNISH_MIN && d.cp < WINNING) problems.push(`${where}: the opponent's move wasn't much of a mistake (${pawns(d.gain!)})`)
  }
  if (process.argv.includes('--verbose')) console.log(`${bad ? 'BAD ' : 'ok  '}${where}: ${pawns(d.cp)}, best ${d.best} ${pawns(d.bestCp)}`)
  for (const san of Object.keys(step.mistakes ?? {}))
    if (!positions[step.key][san]?.pv) problems.push(`${where}: "${san}" is described as a mistake, but Stockfish thinks it is fine`)
}

for (const file of saved.keys()) save(file)

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
console.log('All content checks passed.')
