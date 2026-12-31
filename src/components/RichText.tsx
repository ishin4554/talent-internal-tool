import Markdown, { type Components } from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { normalizeMarkdown, safeHref } from '../../shared/richText.ts'

/** Everything else (raw HTML, images, tables…) is dropped; text inside is kept. */
const ALLOWED = ['p', 'br', 'strong', 'em', 'del', 'ul', 'ol', 'li', 'a', 'hr', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'code', 'pre']

/** The page owns <h1>, so Markdown headings start one level lower. */
const components: Components = {
  h1: ({ children }) => <h2>{children}</h2>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h4>{children}</h4>,
  h4: ({ children }) => <h5>{children}</h5>,
  h5: ({ children }) => <h6>{children}</h6>,
  a: ({ href, children }) => {
    const safe = safeHref(href)
    return safe ? <a href={safe} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>
  },
}

/**
 * Renders admin-written Markdown (JD, section / question help) as React nodes.
 * Raw HTML is never turned into DOM (skipHtml) and links are whitelisted to http(s) / mailto.
 */
export function RichText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={['rich', className].filter(Boolean).join(' ')}>
      <Markdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        skipHtml
        allowedElements={ALLOWED}
        unwrapDisallowed
        urlTransform={(url) => safeHref(url) ?? ''}
        components={components}
      >
        {normalizeMarkdown(text)}
      </Markdown>
    </div>
  )
}
