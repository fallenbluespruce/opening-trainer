// Small helpers for building the page.
type Child = Node | string | false | null | undefined
type Props = Record<string, unknown>

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  el.append(...children.filter((c): c is Node | string => !!c))
  return el
}

export const button = (label: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: cls, onclick }, label)

const root = document.getElementById('app')!
let leave: (() => void) | undefined

/** Replace the whole screen. `cleanup` runs when the next screen appears. */
export function mount(screen: HTMLElement, cleanup?: () => void) {
  leave?.()
  leave = cleanup
  root.replaceChildren(screen)
  scrollTo(0, 0)
}

/** The shared layout for exercises: top bar, board, message, and buttons within thumb reach. */
export function exercise(title: string, board: HTMLElement, onExit: () => void) {
  const bar = h('i')
  const message = h('div', { class: 'message', 'aria-live': 'polite' })
  const actions = h('div', { class: 'actions' })
  const heading = h('h1', {}, title)
  const detail = h('small')
  const el = h(
    'main',
    { class: 'exercise' },
    h('header', {}, h('button', { type: 'button', class: 'icon', 'aria-label': 'Close', onclick: onExit }, '✕'), h('div', { class: 'where' }, heading, detail)),
    h('div', { class: 'progress' }, bar),
    board,
    message,
    actions,
  )
  return {
    el,
    /** What this part is for, and which line it belongs to. */
    where(label: string, line: string) {
      heading.textContent = label
      detail.textContent = line
    },
    progress: (n: number) => (bar.style.width = `${Math.round(n * 100)}%`),
    say(tone: '' | 'good' | 'bad', heading: string, ...body: Child[]) {
      message.className = `message ${tone}`
      message.replaceChildren(h('h2', {}, heading), ...body.filter((c): c is Node | string => !!c).map((c) => (typeof c === 'string' ? h('p', {}, c) : c)))
      message.scrollTop = 0
    },
    actions: (...b: Child[]) => actions.replaceChildren(...b.filter((c): c is Node => !!c)),
  }
}

export const planList = (plan: string[]) => h('ul', {}, ...plan.map((p) => h('li', {}, p)))
