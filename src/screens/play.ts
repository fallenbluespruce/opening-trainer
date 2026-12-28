// The learner plays their side of a line; the app plays the opponent. Used by Drill and by Learn's replay.
import { Chess } from 'chess.js'
import { Board } from '../board.ts'
import { moveLabel, type Opening } from '../lib/book.ts'
import type { Drill } from '../lib/drill.ts'
import { judge, type Analysis } from '../lib/judge.ts'
import { recordAttempt } from '../lib/store.ts'
import { button, exercise, h, mount, planList } from '../ui.ts'

interface Options {
  title: string
  opening: Opening
  analysis: Analysis
  drill: Drill
  /** Show a hint before each move. */
  hints: boolean
  onExit: () => void
  again: () => void
  onFinish?: () => void
}

const REPLY_DELAY = 550

export function play(o: Options) {
  const { drill } = o
  const board = new Board(o.opening.side)
  const ui = exercise(o.title, board.el, o.onExit)
  let timer = 0
  let asked = 0
  let firstTry = 0

  const last = () => drill.round.line.steps[drill.ply - 1]

  function turn(praise?: string) {
    ui.progress(drill.progress)
    if (drill.roundOver) return roundEnd()
    const step = drill.step!
    if (!step.mine) {
      board.show(step.fen, last())
      ui.actions()
      timer = window.setTimeout(() => {
        board.show(step.fenAfter, step)
        drill.advance()
        turn(praise)
      }, REPLY_DELAY)
      return
    }
    ask(praise)
  }

  function ask(praise?: string) {
    const step = drill.step!
    const before = last()
    let missed = false
    let forced = false // the answer is showing, and the learner has to play it

    const miss = () => {
      if (missed) return
      missed = true
      drill.miss()
      recordAttempt(o.opening.side, step.key, false)
    }
    const ready = () => board.show(step.fen, before, onMove)
    const hint = () => {
      ui.say('', 'Hint', step.hint)
      ui.actions(button('Show me', reveal))
    }
    const reveal = () => {
      miss()
      forced = true
      ready()
      board.arrows([{ from: step.from, to: step.to, color: 'green' }])
      ui.say('good', `Play ${moveLabel(step)}`, step.why)
      ui.actions()
    }

    function onMove(san: string) {
      const verdict = judge(step, san, o.analysis)
      if (verdict.kind === 'correct') {
        asked++
        if (!missed) {
          firstTry++
          recordAttempt(o.opening.side, step.key, true)
        }
        board.show(step.fenAfter, step)
        drill.advance()
        return turn(`${step.san}: ${step.why}`)
      }
      if (forced) {
        reveal()
        return
      }
      if (verdict.kind === 'sound') {
        ready()
        ui.say('good', `${san} is a sound move too`, 'It just isn’t the line we’re practicing. Can you find the other one?')
        ui.actions(button('Hint', hint), button('Show me', reveal))
        return
      }
      miss()
      const chess = new Chess(step.fen)
      const wrong = chess.move(san)
      board.show(chess.fen(), wrong)
      if (verdict.reply) board.arrows([{ ...verdict.reply, color: 'red' }])
      ui.say(verdict.mild ? '' : 'bad', verdict.mild ? `${san} is okay, but there’s better` : `Not ${san}`, verdict.text)
      ui.actions(button(verdict.mild ? 'Show the better move' : 'Show the right move', reveal, 'primary'))
    }

    ready()
    if (drill.round.repeat) ui.say('', 'Try this one again', 'You missed this position earlier. What do you play?')
    else if (o.hints) ui.say('', 'Your move', step.hint)
    else ui.say('', 'Your move', before ? `Your opponent played ${moveLabel(before)}.` : 'Start the game.', praise ? h('p', { class: 'small' }, praise) : null)
    ui.actions(!o.hints || drill.round.repeat ? button('Hint', hint) : null, button('Show me', reveal))
  }

  function roundEnd() {
    const { line, repeat } = drill.round
    const go = () => {
      drill.next()
      if (drill.done) finish()
      else turn()
    }
    if (repeat) {
      ui.say('good', 'That’s it', last().why)
    } else {
      ui.say('good', `Line complete: ${line.name}`, planList(line.plan))
    }
    ui.actions(button('Continue', go, 'primary'))
  }

  function finish() {
    o.onFinish?.()
    const missed = [...drill.missed.values()]
    const names = [...new Set(drill.finishedLines.map((l) => l.name))]
    mount(
      h('main', { class: 'home summary' },
        h('h1', {}, missed.length ? 'Session done' : 'No mistakes!'),
        h('p', { class: 'lead' }, `${firstTry} of ${asked} moves right on the first try.`),
        h('h2', {}, 'What you played'),
        h('ul', { class: 'later' }, ...names.map((n) => h('li', {}, h('b', {}, n)))),
        missed.length > 0 && h('h2', {}, 'What to remember'),
        ...missed.map((m) => h('section', {}, h('b', {}, moveLabel(m.step)), h('small', {}, m.line.name), h('p', {}, m.step.why!))),
        h('div', { class: 'stack' }, button('Back to home', o.onExit, 'primary'), button(o.hints ? 'Go through it again' : 'Drill again', o.again))),
    )
  }

  mount(ui.el, () => {
    clearTimeout(timer)
    board.destroy()
  })
  turn()
}
