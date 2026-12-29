// Play it out: carry on from the end of a line against a bot near the player's level.
import { Board } from '../board.ts'
import { openings } from '../content/index.ts'
import { moveLabel, type Line } from '../lib/book.ts'
import { BOT_SEARCH, chooseMove, skill } from '../lib/bot.ts'
import { asGame, findLine, keepGame, newGame, outcome, replay, type BotGame } from '../lib/botgame.ts'
import { engine, releaseEngine } from '../lib/engine.ts'
import { practicedToday, progress } from '../lib/store.ts'
import { button, exercise, h, mount, planList } from '../ui.ts'
import { reviewGame } from './review.ts'

const THINK = 700

export function playOut(line: Line, onExit: () => void) {
  botGame(newGame(line, progress.cards, progress.level), onExit, () => playOut(line, onExit), true)
}

export function botGame(g: BotGame, onExit: () => void, again?: () => void, fresh = false) {
  const line = findLine(g.line, openings)
  const board = new Board()
  const ui = exercise('Play it out', board.el, onExit)
  const chess = replay(g.moves)
  const mine = () => (chess.turn() === 'w') === (g.side === 'white')
  const lastMove = () => chess.history({ verbose: true }).at(-1)
  let gone = false
  mount(ui.el, () => {
    gone = true
    releaseEngine()
    board.destroy()
  })
  board.face(g.side)
  ui.el.querySelector('.progress')!.remove()

  const show = (onMove?: (san: string) => void) => board.show(chess.fen(), lastMove(), onMove)
  const plan = () => line && h('details', { class: 'plan' }, h('summary', {}, 'Your plan'), planList(line.plan))

  function save() {
    g.moves = chess.history()
    // Without a move by the learner, there is nothing to come back to.
    keepGame(g.moves.length > g.from + 1 && !chess.isGameOver() ? g : undefined)
  }

  function turn() {
    if (chess.isGameOver()) return end()
    if (!mine()) return void reply()
    show((san) => {
      chess.move(san)
      practicedToday()
      save()
      turn()
    })
    const last = lastMove()
    ui.say('', 'Your move', last && g.moves.length > g.from ? `The bot played ${moveLabel({ fen: last.before, san: last.san })}.` : null, plan())
    const undo = button('Take back', () => {
      chess.undo()
      chess.undo()
      save()
      turn()
    })
    // Back to the learner's previous move, but not into the opening line.
    undo.disabled = chess.history().length < g.from + 3
    ui.actions(undo, button('End game', stop))
  }

  async function reply() {
    show()
    ui.say('', 'The bot is thinking…')
    ui.actions()
    const fen = chess.fen()
    try {
      const [scores] = await Promise.all([engine().analyse(fen, BOT_SEARCH), new Promise((r) => setTimeout(r, THINK))])
      if (gone) return
      chess.move(chooseMove(fen, scores, skill(g.level), Math.random, lastMove()).san)
      save()
      turn()
    } catch {
      if (gone) return
      releaseEngine()
      ui.say('bad', 'The bot stopped', 'It couldn’t run on this device right now. Everything else in the app still works.')
      ui.actions(button('Leave', onExit), button('Try again', () => void reply(), 'primary'))
    }
  }

  const finishButtons = () => [
    again && button('Play again', again),
    g.moves.length > g.from && button('Review the game', () => (keepGame(undefined), reviewGame(asGame(g), onExit)), 'primary'),
  ]

  function stop() {
    show()
    ui.say('', 'End the game here?', 'You can review it to see how you did. If you close it with ✕ instead, you can carry on later.')
    ui.actions(button('Keep playing', turn), button('End it', () => {
      g.moves = chess.history()
      keepGame(undefined)
      ui.say('', 'Game ended', 'Want to see which moves worked and which didn’t?')
      ui.actions(...finishButtons(), !(g.moves.length > g.from) && button('Done', onExit, 'primary'))
    }, 'primary'))
  }

  function end() {
    show()
    save()
    const { result, how } = outcome(g)
    ui.say(result === 'win' ? 'good' : '', result === 'win' ? 'You won!' : result === 'loss' ? 'The bot won this one' : 'It’s a draw', how)
    ui.actions(...finishButtons())
  }

  if (!fresh) return turn()
  show()
  ui.say('', 'Now play it out', `This is where ${line?.name ?? 'the line'} ends${line && g.from < line.steps.length ? ' for now' : ''}. Play on against a bot at about level ${g.level}.`, line && planList(line.plan))
  ui.actions(button('Not now', onExit), button('Play', turn, 'primary'))
}
