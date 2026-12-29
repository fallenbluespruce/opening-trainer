// Compares the bot with real opponents: how much do they give away per move?
// Run: node scripts/calibrate-bot.ts <Chess.com username> [level] [games]
// The opponents in that player's recent games are the reference. Nothing is saved.
import { availableParallelism } from 'node:os'
import { BOT_SEARCH, chooseMove, skill } from '../src/lib/bot.ts'
import { fetchGames } from '../src/lib/chesscom.ts'
import { finished, positionsOf, winChance } from '../src/lib/review.ts'
import { Chess } from 'chess.js'
import { Engine } from './engine.ts'

const [name, level = '600', count = '24'] = process.argv.slice(2)
const FROM = 14 // half-moves: the bot takes over after the opening
const TO = 80
const DEPTH = 11

interface Tally { losses: number[]; mates: number; mated: number }
const tally = (): Tally => ({ losses: [], mates: 0, mated: 0 })

async function measure(e: Engine, moves: string[], sides: number[], t: Tally) {
  const fens = positionsOf(moves)
  const at = new Map<number, number>()
  const score = async (i: number) => {
    if (!at.has(i)) at.set(i, (finished(fens[i]) ?? (await e.analyse(fens[i], { depth: DEPTH })))[0].cp)
    return at.get(i)!
  }
  for (let i = FROM; i < Math.min(moves.length, TO); i++) {
    if (!sides.includes(i % 2)) continue
    const before = await score(i)
    if (before === 9999) (t.mates++, moves[i].endsWith('#') && t.mated++)
    const chance = winChance(before)
    if (chance < 10 || chance > 90) continue // already decided: losses say little
    t.losses.push(Math.max(0, chance - winChance(-(await score(i + 1)))))
  }
}
const report = (who: string, t: Tally) => {
  const share = (n: number) => `${((100 * t.losses.filter((l) => l >= n).length) / t.losses.length).toFixed(0)}%`
  console.log(`${who.padEnd(10)} ${t.losses.length} moves, average loss ${(t.losses.reduce((a, b) => a + b, 0) / t.losses.length).toFixed(1)}, 5+: ${share(5)}, 10+: ${share(10)}, 20+: ${share(20)}, 40+: ${share(40)}, mates in one found ${t.mated}/${t.mates}`)
}

const games = (await fetchGames(name)).filter((g) => g.moves.length > FROM + 10 && Math.abs(g.opponent.rating - +level) <= 100).slice(0, +count)
console.log(`${games.length} games, opponents rated ${Math.round(games.reduce((a, g) => a + g.opponent.rating, 0) / games.length)} on average`)
const people = tally()
const bot = tally()
const queue = games.flatMap((g) => [{ g, bot: false }, { g, bot: true }])
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
  const e = new Engine()
  await e.start()
  for (let job; (job = queue.shift()); ) {
    if (!job.bot) {
      await measure(e, job.g.moves, [job.g.side === 'white' ? 1 : 0], people)
      continue
    }
    // The bot plays both sides, from the same positions the real games had after the opening.
    const c = new Chess()
    for (const m of job.g.moves.slice(0, FROM)) c.move(m)
    let last
    while (!c.isGameOver() && c.history().length < TO) {
      const all = await e.analyse(c.fen(), { depth: BOT_SEARCH.depth, multipv: BOT_SEARCH.lines })
      last = c.move(chooseMove(c.fen(), all, skill(+level), Math.random, last).san)
    }
    await measure(e, c.history(), [0, 1], bot)
  }
  e.stop()
}))
report('People', people)
report('Bot', bot)
