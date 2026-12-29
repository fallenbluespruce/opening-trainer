// Tells the learner what each part of a lesson is for, and which variation they are in.
import type { Line, Opening } from './book.ts'
import type { Round } from './practice.ts'

export interface Phase {
  label: string
  goal: string
}

const RECALL: Record<NonNullable<Round['purpose']>, Phase> = {
  again: { label: 'Same moves, from memory', goal: 'Repetition for practice: playing the new moves again without hints is what makes them stick.' },
  due: { label: 'Review', goal: 'You learned this earlier. Let’s check that you still remember it.' },
  games: { label: 'From your games', goal: 'You left the line here in a real game, so it gets extra practice.' },
  practice: { label: 'Repetition for practice', goal: 'You’ve seen these moves before. Play them from memory, and watch for your opponent’s replies.' },
}

export function phase(r: Round): Phase {
  if (r.repeat) return { label: 'Second try', goal: 'You missed this one earlier.' }
  switch (r.mode) {
    case 'teach':
      if (r.start > r.line.sharedPlies) return { label: 'More of this line', goal: 'Learn the next few moves.' }
      return r.line.insteadOf ? { label: 'New variation', goal: 'Learn what to do when your opponent plays something different.' } : { label: 'New moves', goal: 'Learn what each move is for.' }
    case 'hints':
      return { label: 'Your turn, with hints', goal: 'Play the moves you just saw. The hints will help you.' }
    case 'punish':
      return { label: 'Punish the mistake', goal: 'Find the best reply to a common mistake.' }
    case 'why':
      return { label: 'Why this move?', goal: 'Understand the idea behind a move.' }
    case 'recall':
      return RECALL[r.purpose ?? 'practice']
  }
}

/** The number of half-moves after which a line can't be any other line of its opening. */
export function uniqueAfter(line: Line, lines: Line[]) {
  let shared = 0
  for (const other of lines) {
    if (other.id === line.id) continue
    let n = 0
    while (n < line.steps.length && line.steps[n].san === other.steps[n]?.san) n++
    shared = Math.max(shared, n)
  }
  return shared + 1
}

/**
 * The opening and line for the top bar. When playing from memory, the line's name appears only once
 * the opponent has shown it, because it would give their next move away.
 */
export function whereAmI(r: Round, ply: number, opening: Opening) {
  if (r.mode === 'punish') return opening.name
  const secret = r.mode === 'recall' && ply < uniqueAfter(r.line, opening.lines)
  return secret ? opening.name : `${opening.name}, ${r.line.name}`
}

/** "3… Nf6 instead of 3… Bc5", for the move where a variation begins. */
export const split = (line: Line) => (line.insteadOf ? `${line.insteadOf.played} instead of ${line.insteadOf.usual}` : undefined)
