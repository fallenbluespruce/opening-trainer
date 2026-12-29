// Runs any practice: teaches moves, lets the learner play their side, and plays the opponent.
import { Chess } from 'chess.js'
import { Board } from '../board.ts'
import { analysis, openings } from '../content/index.ts'
import { moveLabel, whyCard, type Step } from '../lib/book.ts'
import { phase, split, whereAmI } from '../lib/guide.ts'
import { judge } from '../lib/judge.ts'
import { shuffle, type Practice } from '../lib/practice.ts'
import type { Grade } from '../lib/schedule.ts'
import { introducePosition, practicedToday, progress, record } from '../lib/store.ts'
import { button, exercise, h, mount, planList } from '../ui.ts'
import { summary, type Results } from './summary.ts'

interface Options {
  title: string
  practice: Practice
  onExit: () => void
  again: () => void
}

const REPLY_DELAY = 550
const NEXT_DELAY = 1100

export function play(o: Options) {
  const { practice } = o
  const board = new Board()
  const results: Results = { asked: 0, firstTry: 0, learned: new Map() }
  const ui = exercise(o.title, board.el, () => (results.asked ? finish() : o.onExit()))
  let timer = 0
  const later = (fn: () => void, ms: number) => (timer = window.setTimeout(fn, ms))

  const last = (): Step | undefined => practice.round.line.steps[practice.ply - 1]

  /** Keep the top bar in step with the lesson. */
  const where = () => ui.where(phase(practice.round).label, whereAmI(practice.round, practice.ply, openings[practice.round.line.opening]))
  const them = () => (practice.round.line.side === 'white' ? 'Black' : 'White')

  function startRound() {
    if (practice.done) return finish()
    where()
    board.face(practice.round.line.side)
    ui.el.classList.toggle('quiz', practice.round.mode === 'why')
    if (practice.round.mode === 'teach') teach()
    else if (practice.round.mode === 'why') question()
    else turn()
  }

  function nextRound() {
    practice.next()
    startRound()
  }

  // --- Teaching: step through with explanations ---

  function teach() {
    const { line, start, end } = practice.round
    const whole = end === line.steps.length
    let shown = start // half-moves currently on the board

    function draw() {
      practice.touch() // reading through the moves counts as session time
      const step = line.steps[shown - 1]
      board.show(step?.fenAfter ?? line.steps[0].fen, step)
      ui.progress(practice.progress)
      if (shown === start) {
        const variation = split(line)
        const from = variation && start <= line.sharedPlies ? `The moves are the same as before, until ${them()} plays ${variation}.` : start ? `You already know the moves so far. Now for what comes after ${moveLabel(step)}.` : 'Tap Next to see each move and why it’s played.'
        ui.say('', line.name, line.summary, from)
      } else {
        if (step.mine) board.arrows([{ from: step.from, to: step.to, color: 'green' }])
        ui.say(step.mine ? 'good' : '', `${step.mine ? 'You play' : 'Opponent plays'} ${moveLabel(step)}`, step.why)
      }
      const back = button('Back', () => (shown--, draw()))
      back.disabled = shown === start
      ui.actions(back, shown < end ? button('Next', () => (shown++, draw()), 'primary') : whole ? button('Next', plan, 'primary') : button('Now play it yourself', done, 'primary'))
    }
    function plan() {
      ui.say('', 'Your plan from here', planList(line.plan))
      ui.actions(button('Back', draw), button('Now play it yourself', done, 'primary'))
    }
    draw()
    const done = nextRound
  }

  // --- Why questions ---

  function question() {
    const step = practice.step!
    const { side } = practice.round.line
    const quiz = step.quiz!
    ui.progress(practice.progress)
    board.show(step.fenAfter, step)
    board.arrows([{ from: step.from, to: step.to, color: 'blue' }])
    ui.say('', `Why does ${side === 'white' ? 'White' : 'Black'} play ${moveLabel(step)}?`)
    const pick = (answer: string) => {
      const right = answer === quiz.right
      results.asked++
      if (right) results.firstTry++
      else practice.miss()
      practicedToday()
      record(whyCard(step), right ? 'right' : 'wrong')
      practice.advance()
      ui.el.classList.remove('quiz')
      ui.say(right ? 'good' : 'bad', right ? 'Exactly' : 'Not quite', right ? null : h('p', {}, h('b', {}, `${quiz.right}.`)), step.why)
      ui.actions(button('Continue', nextRound, 'primary'))
    }
    ui.actions(...shuffle([quiz.right, ...quiz.wrong]).map((a) => button(a, () => pick(a))))
  }

  // --- Playing ---

  function turn(praise?: string) {
    ui.progress(practice.progress)
    where()
    if (practice.roundOver) return roundEnd()
    const step = practice.step!
    if (step.mine) return ask(step, praise)
    board.show(step.fen, last())
    ui.actions()
    later(() => {
      board.show(step.fenAfter, step)
      practice.advance()
      turn(praise)
    }, REPLY_DELAY)
  }

  function ask(step: Step, praise?: string) {
    const id = step.card
    const punish = practice.round.mode === 'punish'
    const isNew = !progress.cards[id]
    const before = last()
    const hints = practice.round.mode === 'hints'
    const { round, ply } = practice
    // At the start of a part: what it is for. At the start of a variation: what makes it different.
    const goal = ply <= round.start + 1 && !punish && !round.repeat ? phase(round).goal : null
    const variation = ply === round.line.sharedPlies + 1 ? split(round.line) : undefined
    const theirs = before && (variation ? `${them()} played ${variation}. You’re now in “${round.line.name}”.` : `Your opponent played ${moveLabel(before)}.`)
    let missed = false
    let hinted = false
    let forced = false // the answer is showing, and the learner has to play it

    const save = (grade: Grade) => {
      practicedToday()
      record(id, grade)
    }
    const miss = () => {
      if (missed) return
      missed = true
      practice.miss()
      save('wrong')
    }
    const ready = () => board.show(step.fen, before, onMove)
    const hint = () => {
      hinted = true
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
      const verdict = judge(step, san, analysis)
      if (verdict.kind === 'correct') {
        results.asked++
        if (!missed) {
          results.firstTry++
          if (hints) {
            practicedToday()
            introducePosition(id)
          } else save(hinted ? 'hint' : 'right')
        }
        if (hints && isNew) results.learned.set(step.card, step)
        board.show(step.fenAfter, step)
        practice.advance()
        return turn(`${step.san} was right. ${step.why}`)
      }
      if (forced) return reveal()
      if (verdict.kind === 'sound') {
        ready()
        ui.say('good', `${san} is a sound move too`, punish ? 'There’s another one we have in mind. Can you find it?' : 'It just isn’t the line we’re practicing. Can you find the other one?')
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
    if (punish) ui.say('', 'Punish the mistake', `Your opponent has gone wrong, and just played ${before!.san}. What’s your best reply?`)
    else if (practice.round.repeat) ui.say('', 'Try this one again', 'You missed this position earlier. What do you play?')
    else if (hints) ui.say('', 'Your move', step.hint, variation ? h('p', { class: 'small' }, theirs!) : goal && h('p', { class: 'small' }, goal))
    else ui.say('', 'Your move', theirs || `Start the ${openings[round.line.opening].name}.`, goal ? h('p', { class: 'small' }, goal) : praise ? h('p', { class: 'small' }, praise) : null)
    ui.actions(hints ? null : button('Hint', hint), button('Show me', reveal))
  }

  function roundEnd() {
    const { line, end, repeat, mode } = practice.round
    if (mode === 'punish') {
      ui.say('good', line.name, last()!.why)
      ui.actions(button('Continue', nextRound, 'primary'))
      return
    }
    if (!repeat && end === line.steps.length) {
      ui.say('good', `Line complete: ${line.name}`, planList(line.plan))
      ui.actions(button('Continue', nextRound, 'primary'))
      return
    }
    ui.say('good', 'That’s it', last()!.why)
    ui.actions()
    later(nextRound, NEXT_DELAY)
  }

  const finish = () => summary({ practice, results, onExit: o.onExit, again: o.again })

  mount(ui.el, () => {
    clearTimeout(timer)
    board.destroy()
  })
  startRound()
}
