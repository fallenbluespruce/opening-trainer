import { ORDER, openings } from '../content/index.ts'
import { Drill } from '../lib/drill.ts'
import { isLearned, storageWorks } from '../lib/store.ts'
import { button, h, mount } from '../ui.ts'
import { learn } from './learn.ts'
import { play } from './play.ts'

export function home() {
  const { opening, analysis } = openings.italian
  const learned = opening.lines.filter((l) => isLearned(opening.id, l.id))
  const next = opening.lines.find((l) => !isLearned(opening.id, l.id))
  const drill = (lines = opening.lines, rounds = 4) =>
    play({ title: 'Drill', opening, analysis, drill: new Drill(lines, rounds), hints: false, onExit: home, again: () => drill(lines, rounds) })
  const drillLearned = () => drill(learned, learned.length === 1 ? 2 : 4)

  mount(
    h(
      'main',
      { class: 'home' },
      h('h1', {}, opening.name),
      h('p', { class: 'lead' }, `You play White. ${opening.tagline}.`),
      h('div', { class: 'meter', role: 'img', 'aria-label': `${learned.length} of ${opening.lines.length} lines learned` },
        ...opening.lines.map((l) => h('i', { class: isLearned(opening.id, l.id) ? 'on' : '' }))),
      h('p', { class: 'small' }, `${learned.length} of ${opening.lines.length} lines learned`),
      h('div', { class: 'stack' },
        next ? button(`Learn: ${next.name}`, () => learn(next), 'primary') : button('Drill from memory', drillLearned, 'primary'),
        next && learned.length > 0 && button(`Drill what I’ve learned (${learned.length})`, drillLearned),
        next && button('Drill all six lines anyway', () => drill(opening.lines, 6), 'quiet')),
      h('h2', {}, 'Lines'),
      h('div', { class: 'lines' },
        ...opening.lines.map((l) =>
          h('button', { type: 'button', onclick: () => learn(l) },
            h('span', {}, h('b', {}, l.name), h('small', {}, l.summary)),
            h('em', { class: isLearned(opening.id, l.id) ? 'done' : '' }, isLearned(opening.id, l.id) ? '✓ Learned' : 'New')))),
      h('h2', {}, 'Coming later'),
      h('ul', { class: 'later' }, ...ORDER.slice(1).map((o) => h('li', {}, h('b', {}, o.name), h('small', {}, o.side)))),
      !storageWorks && h('p', { class: 'warning' }, 'This browser isn’t letting the app save, so your progress will be lost when you close it.'),
    ),
  )
}
