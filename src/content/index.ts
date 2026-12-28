// Every opening file in this folder is picked up automatically.
import { buildOpening, type Opening, type OpeningData } from '../lib/book.ts'
import type { Analysis } from '../lib/judge.ts'

const files = import.meta.glob<OpeningData>('./*.json', { eager: true, import: 'default' })
const scores = import.meta.glob<Analysis>('./analysis/*.json', { eager: true, import: 'default' })

export const ORDER = [
  { id: 'italian', name: 'Italian Game', side: 'White' },
  { id: 'caro-kann', name: 'Caro-Kann', side: 'Black against 1.e4' },
  { id: 'slav', name: 'Slav setup', side: 'Black against 1.d4' },
  { id: 'london', name: 'London System', side: 'White' },
]

export const openings: Record<string, { opening: Opening; analysis: Analysis }> = Object.fromEntries(
  Object.entries(files).map(([path, data]) => [
    data.id,
    { opening: buildOpening(data), analysis: scores[path.replace('./', './analysis/')] },
  ]),
)
