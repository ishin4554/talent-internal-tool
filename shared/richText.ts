// Tiny, safe formatting for long descriptions: paragraphs, **bold**, bullet lists and --- dividers.
// Parsed into blocks so the UI renders React nodes (no HTML injection).

export type RichBlock = { type: 'p'; lines: string[] } | { type: 'ul'; items: string[] } | { type: 'hr' }
export interface InlineSpan {
  text: string
  bold: boolean
}

const BULLET = /^\s*(?:[-*]\s+|・\s*)(.*)$/
const DIVIDER = /^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/

function classify(line: string): 'blank' | 'hr' | 'li' | 'text' {
  if (line.trim() === '') return 'blank'
  if (DIVIDER.test(line)) return 'hr'
  return BULLET.test(line) ? 'li' : 'text'
}

export function parseRichText(src: string): RichBlock[] {
  const blocks: RichBlock[] = []
  for (const line of src.replace(/\r\n?/g, '\n').split('\n')) {
    const kind = classify(line)
    const last = blocks.at(-1)
    if (kind === 'blank') blocks.push({ type: 'p', lines: [] })
    else if (kind === 'hr') blocks.push({ type: 'hr' })
    else if (kind === 'li') {
      const item = (BULLET.exec(line)?.[1] ?? '').trim()
      if (last?.type === 'ul') blocks[blocks.length - 1] = { type: 'ul', items: [...last.items, item] }
      else blocks.push({ type: 'ul', items: [item] })
    } else if (last?.type === 'p') blocks[blocks.length - 1] = { type: 'p', lines: [...last.lines, line.trim()] }
    else blocks.push({ type: 'p', lines: [line.trim()] })
  }
  return blocks.filter((b) => b.type !== 'p' || b.lines.length > 0)
}

/** Split a line into plain and **bold** spans; an unmatched ** stays as text. */
export function parseInline(line: string): InlineSpan[] {
  const parts = line.split('**')
  const closed = parts.length % 2 === 1
  const spans = parts.map((text, i) => ({ text, bold: i % 2 === 1 }))
  const fixed = closed ? spans : [...spans.slice(0, -2), { text: `${spans.at(-2)!.text}**${spans.at(-1)!.text}`, bold: false }]
  return fixed.filter((s) => s.text !== '')
}
