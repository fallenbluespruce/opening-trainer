// Game review: labels for every move, and a board to try what would have been better.
import { Chess } from 'chess.js'
import { Board } from '../board.ts'
import { chart } from '../chart.ts'
import { openings } from '../content/index.ts'
import { moveLabel } from '../lib/book.ts'
import type { Game } from '../lib/chesscom.ts'
import { departureText, findDeparture } from '../lib/deviations.ts'
import { engine, releaseEngine, type Line } from '../lib/engine.ts'
import { bookMoves, finished, isError, LABELS, review, toSan, winChance, type Label, type Review, type Reviewed } from '../lib/review.ts'
import { analyseGame } from '../lib/reviews.ts'
import { button, exercise, h, mount } from '../ui.ts'

const TONE = { good: '#0b7a4b', warn: '#b26a00', bad: '#c62f2f', '': '#5a6070' }
const badge = (l: Label) => h('i', { class: `badge ${LABELS[l].tone}`, 'aria-hidden': 'true' }, LABELS[l].icon)
/** Moves that lose less than this much winning chance are fine when trying things out. */
const FINE = 5
const REPLY_DELAY = 500

export function reviewGame(game: Game, onExit: () => void, note = '') {
  let stopped = false
  const leave = () => {
    stopped = true
    releaseEngine()
    onExit()
  }
  const bar = h('i')
  const status = h('p', { class: 'status', role: 'status' }, 'Starting Stockfish…')
  mount(h('main', { class: 'home' },
    h('h1', {}, 'Reviewing your game'),
    h('p', { class: 'lead' }, `As ${game.side === 'white' ? 'White' : 'Black'} against ${game.opponent.name}. Keep the app open until it’s done.`),
    h('div', { class: 'progress' }, bar), status, button('Cancel', leave, 'quiet wide')))

  // Keep the phone from locking halfway. Not every browser can.
  let lock: { release(): Promise<void> } | undefined
  ;(navigator as any).wakeLock?.request('screen').then((l: typeof lock) => (stopped ? l!.release() : (lock = l)), () => {})

  analyseGame(game, (done, total) => {
    bar.style.width = `${(100 * done) / total}%`
    status.textContent = `Move ${Math.ceil(done / 2)} of ${Math.ceil(total / 2)}`
  }, () => stopped)
    .then((scores) => {
      if (!scores || stopped) return
      overview({ game, r: review(game.moves, scores, game.side, bookMoves(Object.values(openings))), leave, note })
    })
    .catch(() => {
      if (stopped) return
      releaseEngine()
      status.textContent = 'The review couldn’t run on this device right now. Everything else in the app still works.'
    })
    .finally(() => lock?.release().catch(() => {}))
}

interface Ctx {
  game: Game
  r: Review
  leave: () => void
  note: string
}

function overview(c: Ctx) {
  const { game, r } = c
  const them = game.side === 'white' ? 'black' : 'white'
  const back = () => overview(c)
  const mistakes = r.moves.filter((m) => m.side === game.side && isError(m.label))
  const graph = chart(r.moves, game.side, 120, (at) => walk(c, at))
  const departure = findDeparture(game, Object.values(openings))
  const rows = (Object.keys(LABELS) as Label[]).filter((l) => r.counts.white[l] + r.counts.black[l])

  mount(h('main', { class: 'home review' },
    h('h1', {}, game.outcome === 'win' ? 'You won' : game.outcome === 'loss' ? 'You lost' : game.outcome === 'draw' ? 'A draw' : 'Your practice game'),
    h('p', { class: 'lead' }, `As ${game.side === 'white' ? 'White' : 'Black'} against ${game.opponent.name}${Number.isFinite(game.opponent.rating) ? ` (${game.opponent.rating})` : ''}.`),
    c.note && h('p', { class: 'small' }, c.note),
    h('div', { class: 'accuracy' },
      h('div', {}, h('b', {}, `${r.accuracy[game.side]}%`), h('small', {}, 'Your accuracy')),
      h('div', {}, h('b', {}, `${r.accuracy[them]}%`), h('small', {}, 'Your opponent’s'))),

    h('div', { class: 'stack' },
      mistakes.length > 0 && button(mistakes.length === 1 ? 'Fix your mistake' : `Fix your ${mistakes.length} mistakes`, () => attempt(c, mistakes[0], back), 'primary'),
      button('Walk through the game', () => walk(c, 0), mistakes.length ? '' : 'primary')),

    h('h2', {}, 'Your chance to win'),
    graph.el,
    h('p', { class: 'small' }, 'Above the middle line, you were ahead. Dots are your mistakes. Tap anywhere to see that position.'),

    h('h2', {}, 'Move by move'),
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'hidden' }, 'Type')), h('th', { scope: 'col' }, 'You'), h('th', { scope: 'col' }, 'Opponent'))),
      h('tbody', {}, ...rows.map((l) => h('tr', {}, h('th', { scope: 'row' }, badge(l), LABELS[l].name), h('td', {}, String(r.counts[game.side][l])), h('td', {}, String(r.counts[them][l])))))),

    departure && h('h2', {}, 'The opening'),
    departure && h('p', {}, departureText(departure)),

    mistakes.length > 0 && h('h2', {}, 'Your mistakes'),
    ...mistakes.map((m) => h('section', {},
      h('b', {}, badge(m.label), `${moveLabel(m)}, ${LABELS[m.label].name.toLowerCase()}`),
      h('p', {}, m.text),
      h('div', { class: 'pair' }, button('Try something better', () => attempt(c, m, back)), button('See it in the game', () => walk(c, m.ply + 1))))),

    h('details', {}, h('summary', {}, 'All moves'),
      h('div', { class: 'lines' }, ...r.moves.map((m) => h('button', { type: 'button', onclick: () => walk(c, m.ply + 1) }, h('span', {}, badge(m.label), moveLabel(m)), h('small', {}, LABELS[m.label].name))))),
    h('p', { class: 'small' }, 'The labels follow the same idea as Chess.com’s Game Review, but the exact numbers can differ.'),
    button('Back', c.leave, 'quiet wide')), () => graph.destroy())
}

/** Step through the game. */
function walk(c: Ctx, at: number) {
  const { game, r } = c
  const board = new Board()
  const ui = exercise(`Against ${game.opponent.name}`, board.el, () => overview(c))
  const graph = chart(r.moves, game.side, 48, (to) => ((at = to), draw()), at)
  ui.el.querySelector('.progress')!.replaceWith(graph.el)
  ui.el.classList.add('walk')
  board.face(game.side)
  const go = (to: number) => ((at = to), graph.set(at), draw())

  function draw() {
    const m: Reviewed | undefined = r.moves[at - 1]
    board.show(m ? m.fenAfter : r.moves[0].fen, m)
    const back = button('Back', () => go(at - 1))
    back.disabled = at === 0
    const next = button('Next', () => go(at + 1), 'primary')
    next.disabled = at === r.moves.length
    const better = m && m.side === game.side && m.loss >= FINE
    ui.actions(back, better && button('Fix it', () => attempt(c, m, () => walk(c, at))), next)
    if (!m) return ui.say('', 'The start of the game', 'Tap Next, or slide along the graph.')
    board.badge(m.to, LABELS[m.label].icon, TONE[LABELS[m.label].tone])
    const tone = LABELS[m.label].tone
    ui.say(tone === 'warn' ? '' : tone, `${moveLabel(m)}: ${LABELS[m.label].name.toLowerCase()}`, m.text, h('p', { class: 'small' }, `Your chance to win: ${graph.value()}%`))
  }
  mount(ui.el, () => (board.destroy(), graph.destroy()))
  draw()
}

/** Go back to before a mistake and play on from there against Stockfish's best replies. */
function attempt(c: Ctx, m: Reviewed, onExit: () => void) {
  const { game, r } = c
  const board = new Board()
  const ui = exercise('Try something better', board.el, onExit)
  const mistakes = r.moves.filter((x) => x.side === game.side && isError(x.label))
  const later = mistakes.find((x) => x.ply > m.ply)
  const next = () => later && button('Next mistake', () => attempt(c, later, onExit), 'primary')
  let timer = 0
  let gone = false
  mount(ui.el, () => {
    gone = true
    clearTimeout(timer)
    board.destroy()
  })
  board.face(game.side)
  const before = r.moves[m.ply - 1]
  // What went wrong, without giving the better move away.
  const problem = m.text.replace(/ \S+ was better\.$/, '').replace(/ with \S+\.$/, '.').replace(/, starting with \S+\.$/, '.').replace(/ \S+ was more useful.*$/, '')

  function begin() {
    ui.progress(0)
    ask(m.fen, before, () => ui.say('', 'What would be better?', `You played ${moveLabel(m)}. ${problem}`), true)
  }

  const failed = () => {
    if (gone) return
    ui.say('', 'Stockfish stopped', 'Go back and try again.')
    ui.actions(button('Back', onExit, 'primary'))
  }
  const think = async (fen: string): Promise<Line[]> => finished(fen) ?? engine().analyse(fen)

  /** Wait for a move in this position. `first` is the position from the game. */
  function ask(fen: string, last: { from: string; to: string } | undefined, intro: () => void, first = false) {
    const options = think(fen)
    options.catch(failed)
    const ready = () => board.show(fen, last, onMove)
    const show = async () => {
      const best = (await options)[0]
      if (gone) return
      watch(fen, last, best.pv, () => ask(fen, last, intro, first))
    }
    const buttons = () => ui.actions(!first && button('Start over', begin), button('Show me', () => show().catch(failed)), first && next())
    ready()
    intro()
    buttons()

    async function onMove(san: string) {
      const chess = new Chess(fen)
      const move = chess.move(san)
      const after = chess.fen()
      board.show(after, move)
      ui.say('', san, 'Checking…')
      ui.actions()
      let best: Line, reply: Line
      try {
        best = (await options)[0]
        reply = (await think(after))[0]
      } catch {
        return failed()
      }
      if (gone) return
      const isBest = best.pv[0] === move.lan
      const loss = isBest ? 0 : winChance(best.cp) - winChance(-reply.cp)
      const answer = toSan(after, reply.pv)[0]

      if (loss >= FINE) {
        if (answer) board.arrows([{ from: answer.from, to: answer.to, color: 'red' }])
        const same = first && san === m.san
        const mate = reply.cp > 9000
        ui.say('bad', same ? 'That’s what you played in the game' : `${san} isn’t it`, `${answer ? `Your opponent’s best reply is ${answer.san}${answer.san.endsWith('#') ? ', checkmate' : mate ? ', which leads to checkmate' : ''}.` : 'The game ends here.'} You can do better.`)
        ui.actions(button('Show me', () => show().catch(failed)), button('Try again', () => (ready(), intro(), buttons()), 'primary'))
        return
      }
      const praise = isBest ? `${san} is the best move` : `${san} works well`
      if (!answer) {
        ui.say('good', chess.isCheckmate() ? 'Checkmate!' : praise, 'The game ends here.')
        ui.actions(button('Start over', begin), next() || button('Done', onExit, 'primary'))
        return
      }
      const chance = Math.round(winChance(-reply.cp))
      ui.say('good', praise, first ? `Your chance to win is about ${chance}%. In the game it was ${Math.round(game.side === 'white' ? m.white : 100 - m.white)}% after ${m.san}.` : `Your chance to win is about ${chance}%.`, 'Play on to see how it could have gone.')
      ui.actions(button('Play on', () => {
        ui.actions()
        timer = window.setTimeout(() => {
          const then = new Chess(after)
          const theirs = then.move(answer.san)
          if (finished(then.fen())) {
            board.show(then.fen(), theirs)
            ui.say('', `Your opponent plays ${theirs.san}`, 'The game ends here.')
            ui.actions(button('Start over', begin), button('Done', onExit, 'primary'))
          } else ask(then.fen(), theirs, () => ui.say('', 'Your move', `Your opponent plays ${theirs.san}, the strongest reply.`))
        }, REPLY_DELAY)
      }, later ? '' : 'primary'), first && next())
    }
  }

  /** Step through Stockfish's line. */
  function watch(fen: string, last: { from: string; to: string } | undefined, pv: string[], back: () => void) {
    const moves = toSan(fen, pv.slice(0, 7))
    let shown = 0
    const draw = () => {
      const now = moves[shown - 1]
      board.show(now ? now.after : fen, now ?? last)
      if (shown === 0) board.arrows([{ from: moves[0].from, to: moves[0].to, color: 'green' }])
      const text = moves.slice(0, Math.max(1, shown)).map((x) => moveLabel({ fen: x.before, san: x.san })).join(', ')
      ui.say('good', shown ? moveLabel({ fen: now.before, san: now.san }) : `The best move is ${moves[0].san}`, shown > 1 ? `So far: ${text}` : shown ? 'Tap Next to see how it could go on.' : 'Tap Next to watch how the game could have gone.')
      const b = button('Back', () => (shown ? (shown--, draw()) : back()))
      ui.actions(b, button('Try it', back), shown < moves.length ? button('Next', () => (shown++, draw()), 'primary') : next())
    }
    draw()
  }

  begin()
}
