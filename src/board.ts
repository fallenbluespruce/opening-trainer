// A thin wrapper around the chessground board.
import { Chess } from 'chess.js'
import { Chessground } from 'chessground'
import type { Api } from 'chessground/api'
import type { Key } from 'chessground/types'
import type { DrawShape } from 'chessground/draw'
import type { Side } from './lib/book.ts'

export type Arrow = { from: string; to?: string; color: 'green' | 'red' | 'blue' }

const name = (fen: string) => (fen.split(' ')[1] === 'w' ? 'white' : 'black') as Side
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

export class Board {
  readonly el = document.createElement('div')
  private api: Api

  constructor() {
    this.el.className = 'board'
    const inner = document.createElement('div')
    this.el.append(inner)
    this.api = Chessground(inner, {
      animation: { enabled: !reducedMotion, duration: 220 },
      highlight: { lastMove: true, check: true },
      movable: { free: false, color: undefined, showDests: true },
      draggable: { showGhost: true },
      premovable: { enabled: false },
      drawable: { enabled: false },
    })
  }

  /** Show a position. If `onMove` is given, the side to move can play. */
  show(fen: string, last?: { from: string; to: string }, onMove?: (san: string) => void) {
    const chess = new Chess(fen)
    const dests = new Map<Key, Key[]>()
    if (onMove)
      for (const m of chess.moves({ verbose: true })) dests.set(m.from as Key, [...(dests.get(m.from as Key) ?? []), m.to as Key])
    this.api.set({
      fen,
      turnColor: name(fen),
      lastMove: last ? [last.from as Key, last.to as Key] : undefined,
      check: chess.isCheck(),
      movable: {
        color: onMove ? name(fen) : undefined,
        dests,
        events: { after: (from, to) => onMove?.(new Chess(fen).move({ from, to, promotion: 'q' }).san) },
      },
    })
    this.api.selectSquare(null)
    this.arrows([])
  }

  face(side: Side) {
    this.api.set({ orientation: side })
  }

  arrows(list: Arrow[]) {
    this.api.setAutoShapes(list.map((a): DrawShape => ({ orig: a.from as Key, dest: a.to as Key | undefined, brush: a.color, modifiers: { lineWidth: 11 } })))
  }

  /** Mark the last move with a small colored badge in the corner of its square. */
  badge(square: string, icon: string, color: string) {
    const html = `<g transform="translate(74,0)"><circle cx="13" cy="13" r="21" fill="${color}" stroke="#fff" stroke-width="2.5"/><text x="13" y="21" text-anchor="middle" font-size="23" font-weight="800" fill="#fff" font-family="system-ui">${icon}</text></g>`
    this.api.state.dom.bounds.clear() // the size measured before the board was on the page is no use
    this.api.setAutoShapes([{ orig: square as Key, customSvg: { html } }])
  }

  destroy() {
    this.api.destroy()
  }
}
