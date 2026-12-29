// What a complete opening file must contain. Used by the content checker and the tests.
import { buildOpening, moveLabel, type OpeningData } from './book.ts'

const sentences = (s: string) => (s.match(/[.!?](?=\s|$)/g) ?? []).length

export function structureProblems(data: OpeningData): string[] {
  let opening
  try {
    opening = buildOpening(data)
  } catch (e) {
    return [(e as Error).message]
  }
  const out: string[] = []
  const n = opening.lines.length
  if (n < 4 || n > 10) out.push(`expected 1 main line and 3-9 variations, found ${n} lines`)
  if (new Set(opening.lines.map((l) => l.id)).size !== n) out.push('two lines have the same id')

  if (opening.punish.length < 5) out.push(`only ${opening.punish.length} Punish positions, should be 5 or more`)
  if (!opening.lines[0].core) out.push('the main line should be core')
  if (opening.lines.flatMap((l) => l.steps.slice(l.sharedPlies)).filter((s) => s.quiz).length < 6) out.push('fewer than 6 Why questions')

  const answers = new Map<string, string>()
  for (const line of opening.lines) {
    const full = Math.ceil(line.steps.length / 2)
    if (full < 6 || full > 8) out.push(`${line.id}: ${full} moves deep, should be 6-8`)
    if (!line.steps.at(-1)!.mine) out.push(`${line.id}: should end on the learner's move`)
    if (!line.plan?.length) out.push(`${line.id}: missing plan`)
    if (!(line.level >= 0)) out.push(`${line.id}: missing level`)
    if (!(line.weight > 0)) out.push(`${line.id}: missing weight`)
    for (const s of line.steps) {
      const at = `${line.id}, ${moveLabel(s)}`
      if (!s.mine) continue
      if (!s.why) out.push(`${at}: missing explanation`)
      else if (sentences(s.why) > 2) out.push(`${at}: explanation is too long`)
      if (!s.hint) out.push(`${at}: missing hint`)
      else if (s.hint.includes(s.san)) out.push(`${at}: the hint gives the move away`)
      const other = answers.get(s.card)
      if (other && other !== s.san) out.push(`${at}: another line plays ${other} in the same position`)
      answers.set(s.card, s.san)
      if (s.quiz && (s.quiz.wrong.length !== 2 || new Set([s.quiz.right, ...s.quiz.wrong]).size !== 3)) out.push(`${at}: a Why question needs one right and two different wrong answers`)
    }
  }
  for (const p of opening.punish) {
    const s = p.steps[p.steps.length - 1]
    if (!(p.level >= 0)) out.push(`${p.id}: missing level`)
    if (!s.why || sentences(s.why) > 2) out.push(`${p.id}: needs an explanation of one or two sentences`)
    if (!s.hint || s.hint.includes(s.san)) out.push(`${p.id}: needs a hint that doesn't give the move away`)
    const other = answers.get(s.card)
    if (other) out.push(`${p.id}: this position is already in a line (${other})`)
    answers.set(s.card, s.san)
  }
  return out
}
