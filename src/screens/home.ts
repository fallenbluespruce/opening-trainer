import { ORDER, openings } from '../content/index.ts'
import type { Line, Opening } from '../lib/book.ts'
import { Drill, Lesson, punishRound, Quiz, whyRounds } from '../lib/practice.ts'
import { library, refreshQuietly } from '../lib/games.ts'
import { report } from '../lib/deviations.ts'
import { streak } from '../lib/schedule.ts'
import { Session } from '../lib/session.ts'
import { coreKnown, punished, standing, upcoming } from '../lib/stats.ts'
import { progress, setMinutes, storageWorks, unlock } from '../lib/store.ts'
import { button, h, mount } from '../ui.ts'
import { savedGame, taughtTo } from '../lib/botgame.ts'
import { backupScreen } from './backup.ts'
import { botGame, playOut } from './bot.ts'
import { gamesScreen, reviewLast } from './games.ts'
import { play } from './play.ts'

/** The first opening is always open. Each next one opens when the one before is known, or by hand. */
export function openOpenings(): Opening[] {
  for (const [i, { id }] of ORDER.entries())
    if (i > 0 && !progress.unlocked.includes(id) && isOpen(i - 1) && coreKnown(openings[ORDER[i - 1].id], progress.cards)) unlock(id)
  return ORDER.filter((_, i) => isOpen(i)).map((o) => openings[o.id])
}
const isOpen = (i: number) => i === 0 || progress.unlocked.includes(ORDER[i].id)

function start() {
  const { minutes, level } = progress
  const openings = openOpenings()
  const played = report(library.games, openings).lines
  play({
    title: `${minutes}-minute session`,
    practice: new Session({ openings, cards: () => progress.cards, minutes, level, focus: () => progress.focus, played }),
    onExit: home,
    again: start,
  })
}

const learn = (line: Line) => play({ title: line.name, practice: new Lesson(line), onExit: home, again: () => learn(line) })
/** Lines at the player's level, plus any higher ones already started. */
const suited = (lines: Line[]) =>
  lines.filter((l) => l.level <= progress.level || l.steps.slice(l.sharedPlies).some((s) => s.mine && progress.cards[s.card]))

const drill = (o: Opening) => play({ title: `Drill: ${o.name}`, practice: new Drill(suited(o.lines), suited(o.lines).length), onExit: home, again: () => drill(o) })
const punish = (o: Opening) => play({ title: 'Punish the mistake', practice: new Quiz(o.punish.map(punishRound)), onExit: home, again: () => punish(o) })
const why = (o: Opening) => play({ title: 'Why this move?', practice: new Quiz(whyRounds(o.lines)), onExit: home, again: () => why(o) })

/** From the end of a line the learner has started, or any line if there is none. */
function playOpening(o: Opening) {
  const lines = suited(o.lines)
  const started = lines.filter((l) => taughtTo(l, progress.cards) > l.sharedPlies)
  const line = (started.length ? started : lines)[Math.floor(Math.random() * (started.length || lines.length))]
  playOut(line, home)
}

function openingSection(o: Opening) {
  const { cards } = progress
  const s = standing(suited(o.lines), cards)
  return h('section', { class: 'opening', id: o.id },
    h('h2', {}, o.name),
    h('p', { class: 'small' }, `You play ${o.side === 'white' ? 'White' : 'Black'}. ${o.tagline}.`),
    h('div', { class: 'meter', role: 'img', 'aria-label': `${s.known} known, ${s.learning} learning, ${s.fresh} new` },
      ...(['known', 'learning', 'fresh'] as const).filter((k) => s[k]).map((k) => h('i', { class: k, style: `flex-grow:${s[k]}` }))),
    h('p', { class: 'key' },
      h('span', { class: 'known' }, `${s.known} known`), h('span', { class: 'learning' }, `${s.learning} learning`), h('span', {}, `${s.fresh} new`)),
    h('p', { class: 'small' }, `${punished(o, cards)} of ${o.punish.length} mistakes punished`),
    h('details', {},
      h('summary', {}, 'Choose what to practice'),
      h('div', { class: 'stack' },
        button('Drill all lines from memory', () => drill(o)),
        button('Punish mistakes', () => punish(o)),
        button('Why questions', () => why(o)),
        button('Play it out against a bot', () => playOpening(o))),
      h('div', { class: 'lines' },
        ...o.lines.map((l) => {
          const p = standing([l], cards)
          const state = p.fresh === 0 ? (p.known === p.total ? 'Known' : 'Learning') : l.level > progress.level && p.fresh === p.total ? `From ${l.level}` : p.fresh < p.total ? `${p.total - p.fresh} of ${p.total}` : 'New'
          return h('button', { type: 'button', onclick: () => learn(l) },
            h('span', {}, h('b', {}, l.name), h('small', {}, l.summary)), h('em', { class: p.fresh ? '' : 'done' }, state))
        }))))
}

function lockedRow({ id, name, side }: (typeof ORDER)[number], after: string) {
  const open = button('Unlock now', () => {
    unlock(id)
    home()
    document.getElementById(id)?.scrollIntoView({ block: 'center' })
  })
  open.setAttribute('aria-label', `Unlock ${name} now`)
  return h('li', {}, h('span', {}, h('b', {}, name), h('small', {}, `${side}. Opens when you know the ${after}.`)), open)
}

export function home() {
  const now = Date.now()
  const saved = savedGame()
  const open = openOpenings()
  const due = upcoming(open, progress.cards, now).now
  const fresh = open.some((o) => standing(suited(o.lines), progress.cards).fresh > 0)
  const days = streak(progress.days, now)
  const today = due ? `${due} ${due === 1 ? 'position' : 'positions'} to review.` : fresh ? 'New moves are ready.' : 'All caught up. Extra practice is always fine.'
  const locked = ORDER.map((o, i) => ({ o, i })).filter(({ i }) => !isOpen(i))

  mount(
    h('main', { class: 'home' },
      h('h1', {}, 'Opening Trainer'),
      h('p', { class: 'lead' }, days ? `${days}-day streak. ${today}` : today),
      h('div', { class: 'choice', role: 'group', 'aria-label': 'Session length' },
        ...[5, 10, 20].map((m) =>
          h('button', { type: 'button', 'aria-pressed': String(m === progress.minutes), onclick: () => (setMinutes(m), home()) }, `${m} min`))),
      button('Start', start, 'primary start'),
      saved && button('Continue your game against the bot', () => botGame(saved, home), 'wide continue'),
      ...open.map(openingSection),
      h('p', { class: 'small note' }, 'A move counts as known once you’ve remembered it over several days.'),
      locked.length > 0 && h('h2', {}, 'Locked for now'),
      locked.length > 0 && h('ul', { class: 'locked' }, ...locked.map(({ o, i }) => lockedRow(o, ORDER[i - 1].name))),
      h('h2', {}, 'Your Chess.com games'),
      h('p', { class: 'small' }, library.username ? `${library.games.length} games imported. Training level: ${progress.level}.` : 'See where your real games leave the lines you’re learning, and practice those spots first.'),
      library.games.length > 0 && button('Review my last game', () => reviewLast(home), 'wide'),
      button(library.username ? 'See what your games show' : 'Import my games', () => gamesScreen(home), 'wide games'),
      button('Back up or restore progress', () => backupScreen(home), 'quiet wide'),
      !storageWorks && h('p', { class: 'warning' }, 'This browser isn’t letting the app save, so your progress will be lost when you close it.')),
  )
}

/** Quietly look for new games when the app opens, and show the result if the home screen is still up. */
export function checkForGames() {
  refreshQuietly(openOpenings()).then((r) => {
    if (r?.added && document.querySelector('.start')) home()
  })
}
