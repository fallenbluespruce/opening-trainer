// Step through a line with explanations, then hand over to a replay with hints.
import { Board } from '../board.ts'
import { openings } from '../content/index.ts'
import { moveLabel, type Line } from '../lib/book.ts'
import { Drill } from '../lib/drill.ts'
import { markLearned } from '../lib/store.ts'
import { button, exercise, mount, planList } from '../ui.ts'
import { home } from './home.ts'
import { play } from './play.ts'

export function learn(line: Line) {
  const { opening, analysis } = openings.italian
  const board = new Board(opening.side)
  const ui = exercise(line.name, board.el, home)
  const first = line.sharedPlies
  let shown = first // half-moves currently on the board

  const replay = () =>
    play({
      title: line.name,
      opening,
      analysis,
      drill: new Drill([line], 1),
      hints: true,
      onExit: home,
      again: () => learn(line),
      onFinish: () => markLearned(opening.id, line.id),
    })

  function draw() {
    const step = line.steps[shown - 1]
    board.show(step?.fenAfter ?? line.steps[0].fen, step)
    ui.progress((shown - first) / (line.steps.length - first))
    if (shown === first) {
      ui.say('', line.name, line.summary, first ? `You already know the first moves. This is the position after ${moveLabel(step)}.` : 'Tap Next to see each move and why it’s played.')
    } else {
      if (step.mine) board.arrows([{ from: step.from, to: step.to, color: 'green' }])
      ui.say(step.mine ? 'good' : '', `${step.mine ? 'You play' : 'Opponent plays'} ${moveLabel(step)}`, step.why)
    }
    const back = button('Back', () => (shown--, draw()))
    back.disabled = shown === first
    ui.actions(back, button('Next', () => (shown === line.steps.length ? plan() : (shown++, draw())), 'primary'))
  }

  function plan() {
    ui.say('', 'Your plan from here', planList(line.plan))
    ui.actions(button('Back', draw), button('Now play it yourself', replay, 'primary'))
  }

  mount(ui.el, () => board.destroy())
  draw()
}
