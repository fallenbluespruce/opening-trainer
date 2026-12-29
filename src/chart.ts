// The graph of a reviewed game: how likely the player was to win after each move.
import { h } from './ui.ts'
import { LABELS, isError, type Reviewed } from './lib/review.ts'
import { moveLabel, type Side } from './lib/book.ts'

const NS = 'http://www.w3.org/2000/svg'
function s(tag: string, props: Record<string, string | number>, ...children: Node[]) {
  const el = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, String(v))
  el.append(...children)
  return el
}

/** `at` counts the moves shown: 0 is the starting position. */
export function chart(moves: Reviewed[], side: Side, height: number, onPick: (at: number) => void, start = moves.length) {
  const mine = [50, ...moves.map((m) => (side === 'white' ? m.white : 100 - m.white))]
  const svg = s('svg', { 'aria-hidden': 'true' })
  const el = h('div', { class: 'chart', role: 'slider', tabindex: 0, 'aria-label': 'Your chance to win, by move', 'aria-valuemin': 0, 'aria-valuemax': moves.length, style: `height:${height}px` })
  el.append(svg)
  let at = start
  let width = 0
  const pad = 6
  const x = (i: number) => pad + (i * (width - 2 * pad)) / Math.max(1, moves.length)
  const y = (v: number) => pad + ((100 - v) * (height - 2 * pad)) / 100

  function draw() {
    width = el.clientWidth
    if (!width) return
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
    const path = mine.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')
    svg.replaceChildren(
      s('path', { class: 'area', d: `${path}L${x(moves.length)} ${y(50)}L${x(0)} ${y(50)}Z` }),
      s('line', { class: 'middle', x1: 0, x2: width, y1: y(50), y2: y(50) }),
      s('line', { class: 'cursor', x1: x(at), x2: x(at), y1: 0, y2: height }),
      s('path', { class: 'curve', d: path }),
      ...moves.filter((m) => m.side === side && isError(m.label)).map((m) => s('circle', { class: 'error', cx: x(m.ply + 1), cy: y(mine[m.ply + 1]), r: 4 })),
      s('circle', { class: 'here', cx: x(at), cy: y(mine[at]), r: 5 }),
    )
    const m = moves[at - 1]
    el.setAttribute('aria-valuenow', String(at))
    el.setAttribute('aria-valuetext', `${m ? `${moveLabel(m)}, ${LABELS[m.label].name}` : 'Start'}, ${Math.round(mine[at])}% chance to win`)
  }
  const go = (to: number) => {
    to = Math.max(0, Math.min(moves.length, to))
    if (to !== at) (api.set(to), onPick(to))
  }
  const point = (e: PointerEvent) => go(Math.round(((e.clientX - el.getBoundingClientRect().left - pad) / (width - 2 * pad)) * moves.length))
  el.addEventListener('pointerdown', (e) => (el.setPointerCapture(e.pointerId), point(e)))
  el.addEventListener('pointermove', (e) => (e.pointerType === 'mouse' || el.hasPointerCapture(e.pointerId)) && point(e))
  el.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -1e4, End: 1e4 }[e.key]
    if (step) (e.preventDefault(), go(at + step))
  })
  const watch = new ResizeObserver(draw)
  watch.observe(el)
  const api = {
    el,
    set(to: number) {
      at = to
      draw()
    },
    /** Chance to win at the current move, 0 to 100. */
    value: () => Math.round(mine[at]),
    destroy: () => watch.disconnect(),
  }
  return api
}
