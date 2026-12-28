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
  if (n < 4 || n > 6) out.push(`expected 1 main line and 3-5 variations, found ${n} lines`)
  if (new Set(opening.lines.map((l) => l.id)).size !== n) out.push('two lines have the same id')

  const answers = new Map<string, string>()
  for (const line of opening.lines) {
    const full = Math.ceil(line.steps.length / 2)
    if (full < 6 || full > 8) out.push(`${line.id}: ${full} moves deep, should be 6-8`)
    if (!line.steps.at(-1)!.mine) out.push(`${line.id}: should end on the learner's move`)
    if (!line.plan?.length) out.push(`${line.id}: missing plan`)
    if (!(line.weight > 0)) out.push(`${line.id}: missing weight`)
    for (const s of line.steps) {
      const at = `${line.id}, ${moveLabel(s)}`
      if (!s.mine) continue
      if (!s.why) out.push(`${at}: missing explanation`)
      else if (sentences(s.why) > 2) out.push(`${at}: explanation is too long`)
      if (!s.hint) out.push(`${at}: missing hint`)
      else if (s.hint.includes(s.san)) out.push(`${at}: the hint gives the move away`)
      const other = answers.get(s.key)
      if (other && other !== s.san) out.push(`${at}: another line plays ${other} in the same position`)
      answers.set(s.key, s.san)
    }
  }
  return out
}
