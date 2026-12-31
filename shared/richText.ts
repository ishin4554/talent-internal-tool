// Helpers for the Markdown renderer (src/components/RichText.tsx): legacy-format fixes and the link whitelist.

const LEGACY_BULLET = /^(\s*)・\s*/
const DIVIDER = /^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/
const LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])\s/
const SAFE_SCHEME = /^(?:https?:\/\/|mailto:)/i

/**
 * Make older JDs (MIN-50 format) render the same under Markdown:
 * - `・item` lines become `- item` list items;
 * - a `---` line right under text gets a blank line first, so it stays a divider instead of turning the
 *   text above into a setext heading (use `#` for headings);
 * - an unindented plain line right after a list item starts a new paragraph instead of being folded into
 *   that item (Markdown "lazy continuation"); indent the line to continue the item.
 */
export function normalizeMarkdown(src: string): string {
  const lines = src.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(LEGACY_BULLET, '$1- '))
  return lines
    .flatMap((line, i) => (i > 0 && needsBreak(lines[i - 1], line) ? ['', line] : [line]))
    .join('\n')
}

function needsBreak(prev: string, line: string): boolean {
  if (prev.trim() === '' || line.trim() === '') return false
  if (DIVIDER.test(line)) return true
  const plain = !/^\s/.test(line) && !LIST_ITEM.test(line)
  return plain && LIST_ITEM.test(prev.trimStart())
}

/** Only absolute http(s) and mailto links are allowed; anything else (javascript:, data:, relative…) → null. */
export function safeHref(url: string | null | undefined): string | null {
  if (!url || url !== url.trim() || /[\u0000-\u001f\u007f]/.test(url)) return null
  return SAFE_SCHEME.test(url) ? url : null
}
