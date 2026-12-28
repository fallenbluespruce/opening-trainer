import { ORDER, openings } from '../content/index.ts'
import type { Line } from '../lib/book.ts'
import { Drill, Lesson } from '../lib/practice.ts'
import { streak } from '../lib/schedule.ts'
import { Session } from '../lib/session.ts'
import { standing, upcoming } from '../lib/stats.ts'
import { progress, setMinutes, storageWorks } from '../lib/store.ts'
import { button, h, mount } from '../ui.ts'
import { backupScreen } from './backup.ts'
import { play } from './play.ts'

function start() {
  const { minutes } = progress
  const lines = openings.italian.lines
  play({ title: `${minutes}-minute session`, practice: new Session({ lines, cards: () => progress.cards, minutes }), onExit: home, again: start })
}

const learn = (line: Line) => play({ title: line.name, practice: new Lesson(line), onExit: home, again: () => learn(line) })
const drill = (lines: Line[]) => play({ title: 'Drill', practice: new Drill(lines, lines.length), onExit: home, again: () => drill(lines) })

export function home() {
  const now = Date.now()
  const opening = openings.italian
  const { cards } = progress
  const s = standing(opening.lines, cards)
  const due = upcoming(opening.lines, cards, now).now
  const days = streak(progress.days, now)
  const today = due ? `${due} ${due === 1 ? 'position' : 'positions'} to review` : s.fresh ? 'New moves are ready' : 'All caught up. Extra practice is always fine.'

  mount(
    h('main', { class: 'home' },
      h('h1', {}, 'Opening Trainer'),
      h('p', { class: 'lead' }, days ? `${days}-day streak. ${today}.`.replace('..', '.') : `${today}.`.replace('..', '.')),
      h('div', { class: 'choice', role: 'group', 'aria-label': 'Session length' },
        ...[5, 10, 20].map((m) =>
          h('button', { type: 'button', 'aria-pressed': String(m === progress.minutes), onclick: () => (setMinutes(m), home()) }, `${m} min`))),
      button('Start', start, 'primary start'),
      h('h2', {}, opening.name),
      h('div', { class: 'meter', role: 'img', 'aria-label': `${s.known} known, ${s.learning} learning, ${s.fresh} new` },
        ...(['known', 'learning', 'fresh'] as const).filter((k) => s[k]).map((k) => h('i', { class: k, style: `flex-grow:${s[k]}` }))),
      h('p', { class: 'key' },
        h('span', { class: 'known' }, `${s.known} known`), h('span', { class: 'learning' }, `${s.learning} learning`), h('span', {}, `${s.fresh} new`)),
      h('p', { class: 'small' }, 'A move counts as known once you’ve remembered it over several days.'),
      h('details', {},
        h('summary', {}, 'Practice one line'),
        h('div', { class: 'lines' },
          ...opening.lines.map((l) => {
            const p = standing([l], cards)
            const state = p.fresh === 0 ? (p.known === p.total ? 'Known' : 'Learning') : p.fresh < p.total ? `${p.total - p.fresh} of ${p.total}` : 'New'
            return h('button', { type: 'button', onclick: () => learn(l) },
              h('span', {}, h('b', {}, l.name), h('small', {}, l.summary)), h('em', { class: p.fresh ? '' : 'done' }, state))
          })),
        h('div', { class: 'stack' }, button('Drill all six lines from memory', () => drill(opening.lines)))),
      h('h2', {}, 'Coming later'),
      h('ul', { class: 'later' }, ...ORDER.slice(1).map((o) => h('li', {}, h('b', {}, o.name), h('small', {}, o.side)))),
      button('Back up or restore progress', () => backupScreen(home), 'quiet wide'),
      !storageWorks && h('p', { class: 'warning' }, 'This browser isn’t letting the app save, so your progress will be lost when you close it.')),
  )
}
