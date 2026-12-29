// What the player's Chess.com games say about their openings.
import { Board } from '../board.ts'
import { analysis, openings } from '../content/index.ts'
import { moveLabel } from '../lib/book.ts'
import { ImportError, pastedGame, type Game } from '../lib/chesscom.ts'
import { departureText, movesText, report, type Gap, type MyHabit } from '../lib/deviations.ts'
import { followRating, forgetGames, importGames, library } from '../lib/games.ts'
import { judge } from '../lib/judge.ts'
import { mainRatings } from '../lib/level.ts'
import { Quiz, type Round } from '../lib/practice.ts'
import { progress, setLevel } from '../lib/store.ts'
import { Chess } from 'chess.js'
import { button, exercise, h, mount } from '../ui.ts'
import { openOpenings } from './home.ts'
import { play } from './play.ts'
import { reviewGame } from './review.ts'

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

/** Look for a newer game first, then review the last one played. */
export async function reviewLast(onExit: () => void) {
  let left = false
  const cancel = () => ((left = true), onExit())
  mount(h('main', { class: 'home' }, h('h1', {}, 'Your last game'), h('p', { class: 'lead', role: 'status' }, 'Checking Chess.com for your newest game…'), button('Cancel', cancel, 'quiet wide')))
  let note = ''
  try {
    await importGames(library.username, openOpenings())
  } catch {
    note = 'Chess.com couldn’t be reached, so this is the last game imported earlier.'
  }
  if (left) return
  if (library.games[0]) reviewGame(library.games[0], onExit, note)
  else gamesScreen(onExit, 'No games to review yet.')
}

/** Reviewing a game without the import. */
function pasteBox(again: () => void) {
  const text = h('textarea', { id: 'pgn', rows: 4, 'aria-describedby': 'pgn-help' })
  const problem = h('p', { class: 'status', role: 'status' })
  const go = (side: 'white' | 'black') => {
    const game = pastedGame(text.value, side)
    if (game) reviewGame(game, again)
    else problem.textContent = 'That doesn’t look like a complete game. Copy the whole PGN and try again.'
  }
  return h('details', {}, h('summary', {}, 'Paste a game to review'),
    h('p', { class: 'small', id: 'pgn-help' }, 'In Chess.com, open a finished game, tap Share, and copy the PGN (the game as text).'),
    h('div', { class: 'stack' }, h('label', { for: 'pgn' }, 'The game’s PGN'), text,
      h('div', { class: 'pair' }, button('I was White', () => go('white')), button('I was Black', () => go('black')))), problem)
}

export function gamesScreen(onExit: () => void, message = '') {
  const again = () => gamesScreen(onExit)
  const status = h('p', { class: 'status', role: 'status' }, message)

  async function run(username: string) {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.import button')]
    buttons.forEach((b) => (b.disabled = true))
    status.textContent = 'Getting your games from Chess.com…'
    try {
      const r = await importGames(username, openOpenings())
      if (!status.isConnected) return // the player has moved on to something else
      const level = r.level > r.levelBefore ? ` Your training level went up to ${r.level}. Well done!` : ''
      gamesScreen(onExit, (r.added ? `${r.added} new ${r.added === 1 ? 'game' : 'games'} imported.` : library.games.length ? 'No new games since last time.' : 'No games to use yet. Games you abandoned are skipped.') + level)
    } catch (e) {
      status.textContent = `${e instanceof ImportError ? e.message : 'Something went wrong with the import.'} Everything else in the app still works.`
      buttons.forEach((b) => (b.disabled = false))
    }
  }

  const back = button('Back', onExit, 'quiet wide')

  if (!library.username) {
    const name = h('input', { type: 'text', id: 'username', name: 'username', autocapitalize: 'none', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', maxlength: 30, required: true })
    const form = h('form', { class: 'stack import', onsubmit: (e: Event) => (e.preventDefault(), run(name.value.trim())) },
      h('label', { for: 'username' }, 'Your Chess.com username'), name, h('button', { type: 'submit', class: 'primary' }, 'Import my games'))
    mount(h('main', { class: 'home' },
      h('h1', {}, 'Your games'),
      h('p', { class: 'lead' }, 'The app reads your public games from Chess.com. No password needed. Your username is saved only on this phone and sent only to Chess.com.'),
      form, status, pasteBox(again), back))
    return
  }

  const open = openOpenings()
  const r = report(library.games, open)
  const habitRound = (m: MyHabit): Round => {
    const ply = m.line.steps.indexOf(m.step)
    return { line: m.line, start: Math.max(0, ply - 1), end: ply + 1, mode: 'recall', purpose: 'games' }
  }
  const practice = (list: MyHabit[]) => play({ title: 'From your games', practice: new Quiz(list.map(habitRound)), onExit: again, again: () => practice(list) })
  const { timeClass, ratings } = mainRatings(library.games)

  const habit = (m: MyHabit) => {
    const ply = m.line.steps.indexOf(m.step)
    const before = movesText(m.line.steps.slice(0, ply).map((s) => s.san))
    const { san } = m.played[0]
    const verdict = judge(m.step, san, analysis)
    return h('section', {},
      h('b', {}, `${moveLabel({ ...m.step, san })} instead of ${m.step.san}`),
      h('small', {}, `${openings[m.line.opening].name}, ${times(m.count)}`),
      before && h('p', { class: 'small' }, `After ${before}`),
      h('p', {}, verdict.kind === 'mistake' ? verdict.text : `${san} is sound too. It just takes you out of the line you’re learning.`),
      button('Practice this', () => practice([m])))
  }

  const gap = (g: Gap) =>
    h('section', {},
      h('b', {}, moveLabel({ fen: g.fen, san: g.san })),
      h('small', {}, `${openings[g.opening].name}, ${times(g.count)}`),
      h('p', { class: 'small' }, `After ${g.moves}`),
      button('Show the position', () => look(g, again)))

  const row = (g: Game) => {
    const d = r.departures.get(g.id)
    return h('section', {},
      h('b', {}, `${g.outcome === 'win' ? 'Won' : g.outcome === 'loss' ? 'Lost' : 'Drew'} as ${g.side === 'white' ? 'White' : 'Black'}`),
      h('small', {}, `${new Date(g.end).toLocaleDateString()}, against ${g.opponent.name}${Number.isFinite(g.opponent.rating) ? ` (${g.opponent.rating})` : ''}`),
      h('p', {}, d ? departureText(d) : 'Not one of your openings.'),
      button('Review', () => reviewGame(g, again)))
  }

  mount(h('main', { class: 'home summary' },
    h('h1', {}, 'Your games'),
    h('p', { class: 'lead' }, `${library.games.length} games by ${library.username}. ${r.games} of them used an opening you’re learning.`),
    h('div', { class: 'stack import' }, button('Check for new games', () => run(library.username), 'primary')),
    status,
    library.games.length > 0 && h('div', { class: 'stack' }, button('Review my last game', () => reviewGame(library.games[0], again))),

    h('h2', {}, 'Where you leave the lines'),
    r.mine.length ? h('p', { class: 'small' }, 'These come up first in your sessions.') : h('p', {}, 'Nothing so far.'),
    ...r.mine.slice(0, 5).map(habit),
    r.mine.length > 1 && h('div', { class: 'stack' }, button('Practice all of these', () => practice(r.mine.slice(0, 10)))),

    h('h2', {}, 'Suggested additions'),
    r.gaps.length ? h('p', { class: 'small' }, 'Your opponents play these often, and the app doesn’t cover them yet.') : h('p', {}, 'No uncovered move has come up more than once.'),
    ...r.gaps.slice(0, 5).map(gap),

    h('h2', {}, 'Training level'),
    h('p', {}, progress.levelByHand
      ? `You set the level to ${progress.level} yourself.`
      : `Level ${progress.level}, based on your ${timeClass ?? ''} rating${ratings.length ? ` (now ${ratings[0]})` : ''}. It changes only after about ten games in a new range.`.replace('  ', ' ')),
    h('div', { class: 'choice levels', role: 'group', 'aria-label': 'Training level' },
      ...[600, 800, 1000, 1200].map((n) => h('button', { type: 'button', 'aria-pressed': String(progress.level === n), onclick: () => (setLevel(n, true), again()) }, String(n)))),
    progress.levelByHand && button('Follow my rating again', () => (followRating(), again()), 'quiet wide'),

    h('h2', {}, 'Recent games'),
    ...library.games.slice(0, 10).map(row),
    pasteBox(again),
    button('Use another username', () => (forgetGames(), again()), 'quiet wide'),
    back))
}

/** The board after a move the app doesn't cover. */
function look(g: Gap, onExit: () => void) {
  const board = new Board()
  const ui = exercise('Suggested addition', board.el, onExit)
  const chess = new Chess(g.fen)
  const move = chess.move(g.san)
  mount(ui.el, () => board.destroy())
  board.face(openings[g.opening].side)
  board.show(chess.fen(), move)
  ui.say('', `Your opponents play ${moveLabel({ fen: g.fen, san: g.san })}`, `It has come up ${times(g.count)}, and none of the lines cover it yet.`, `The moves so far: ${g.moves}`)
  ui.actions(button('Back', onExit, 'primary'))
}
