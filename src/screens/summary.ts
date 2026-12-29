import { openings } from '../content/index.ts'
import { moveLabel, whyCard, type Step } from '../lib/book.ts'
import type { Practice } from '../lib/practice.ts'
import { streak } from '../lib/schedule.ts'
import { upcoming } from '../lib/stats.ts'
import { progress } from '../lib/store.ts'
import { lineToPlay } from '../lib/botgame.ts'
import { playOut } from './bot.ts'
import { button, h, mount } from '../ui.ts'

export interface Results {
  asked: number
  firstTry: number
  /** New moves, by position. */
  learned: Map<string, Step>
}

interface Options {
  practice: Practice
  results: Results
  onExit: () => void
  again: () => void
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

export function summary({ practice, results, onExit, again }: Options) {
  const missed = [...practice.missed.values()]
  const learned = [...results.learned.values()]
  const now = Date.now()
  const next = upcoming(Object.values(openings), progress.cards, now)
  const days = streak(progress.days, now)

  const due = [
    next.now > 0 && `${plural(next.now, 'position')} still to review today`,
    next.tomorrow > 0 && `${plural(next.tomorrow, 'position')} tomorrow`,
    next.week > next.tomorrow && `${plural(next.week, 'position')} in total over the next week`,
    !next.now && !next.week && next.nextInDays !== undefined && `Nothing this week. The next review is in ${plural(next.nextInDays, 'day')}.`,
  ].filter((x): x is string => !!x)

  // An optional extra: carry on from the end of a line against the bot.
  const line = lineToPlay(Object.values(openings).flatMap((o) => o.lines), progress.cards, practice)

  mount(
    h('main', { class: 'home summary' },
      h('h1', {}, missed.length ? 'Session done' : 'No mistakes!'),
      h('p', { class: 'lead' }, `${results.firstTry} of ${results.asked} moves right on the first try.${days > 1 ? ` ${days} days in a row.` : ''}`),
      learned.length > 0 && h('h2', {}, 'What you learned'),
      learned.length > 0 && h('p', { class: 'moves' }, ...learned.map((s) => h('b', {}, moveLabel(s)))),
      missed.length > 0 && h('h2', {}, 'What you missed'),
      ...missed.map((m) =>
        h('section', {},
          h('b', {}, moveLabel(m.step)),
          h('small', {}, `${m.why ? 'Why question. ' : ''}${m.line.name}.${practice.fixed.has(m.why ? whyCard(m.step) : m.step.card) ? ' Right the second time.' : ''}`),
          h('p', {}, m.step.why!))),
      h('h2', {}, 'What’s due next'),
      h('ul', { class: 'later' }, ...due.map((d) => h('li', {}, d))),
      h('div', { class: 'stack' }, button('Back to home', onExit, 'primary'), button('Keep practicing', again)),
      line && h('h2', {}, 'Want to play it out?'),
      line && h('p', {}, `Carry on from the end of ${line.name} against a bot near your level. No clock, and you can stop anytime.`),
      line && button('Play it out', () => playOut(line, onExit), 'wide')),
  )
}
