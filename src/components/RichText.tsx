import { parseInline, parseRichText } from '../../shared/richText.ts'

function Line({ text }: { text: string }) {
  return <>{parseInline(text).map((s, i) => (s.bold ? <strong key={i}>{s.text}</strong> : <span key={i}>{s.text}</span>))}</>
}

/** Renders paragraphs, **bold**, bullet lists and --- dividers as React nodes (never raw HTML). */
export function RichText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={['rich', className].filter(Boolean).join(' ')}>
      {parseRichText(text).map((b, i) => {
        if (b.type === 'hr') return <hr key={i} />
        if (b.type === 'ul') return <ul key={i}>{b.items.map((t, j) => <li key={j}><Line text={t} /></li>)}</ul>
        return <p key={i}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}<Line text={l} /></span>)}</p>
      })}
    </div>
  )
}
