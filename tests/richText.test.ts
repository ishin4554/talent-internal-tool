import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { normalizeMarkdown, safeHref } from '../shared/richText.ts'
import { RichText } from '../src/components/RichText.tsx'

const html = (text: string) => renderToStaticMarkup(createElement(RichText, { text }))

describe('normalizeMarkdown', () => {
  it('turns the legacy ・ bullet into a Markdown list item', () => {
    expect(normalizeMarkdown('・每週一次\n・ 兩小時')).toBe('- 每週一次\n- 兩小時')
  })

  it('keeps --- right under a text line as a divider, not a setext heading', () => {
    expect(normalizeMarkdown('歡迎加入\n---\n下一段')).toBe('歡迎加入\n\n---\n下一段')
  })

  it('ends a list at an unindented plain line (no lazy continuation), keeps indented ones', () => {
    expect(normalizeMarkdown('- a\n說明\n- b\n  續行\n1. c\n下一段')).toBe('- a\n\n說明\n- b\n  續行\n1. c\n\n下一段')
  })

  it('leaves code-free Markdown untouched and normalises CRLF', () => {
    expect(normalizeMarkdown('# 標題\r\n\r\n- a')).toBe('# 標題\n\n- a')
  })
})

describe('safeHref', () => {
  it.each(['https://example.com/a?b=1', 'http://example.com', 'mailto:hr@example.com', 'HTTPS://EXAMPLE.COM'])('allows %s', (url) => {
    expect(safeHref(url)).toBe(url)
  })

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    '/relative/path',
    '//evil.example.com',
    '',
  ])('rejects %s', (url) => {
    expect(safeHref(url)).toBeNull()
  })
})

describe('RichText Markdown rendering', () => {
  it('renders headings one level below the page title', () => {
    expect(html('# 大標\n## 中標\n### 小標')).toBe('<div class="rich"><h2>大標</h2>\n<h3>中標</h3>\n<h4>小標</h4></div>')
  })

  it('renders bold, italic and strikethrough', () => {
    expect(html('**粗** *斜* ~~刪~~')).toContain('<strong>粗</strong> <em>斜</em> <del>刪</del>')
  })

  it('keeps a single newline as a line break and blank lines as paragraphs', () => {
    expect(html('第一行\n第二行\n\n新段落')).toBe('<div class="rich"><p>第一行<br/>\n第二行</p>\n<p>新段落</p></div>')
  })

  it('renders ordered, unordered and nested lists', () => {
    const out = html('1. 填表\n2. 面試\n\n- 活動組\n  - 現場協助\n- 官網組')
    expect(out).toContain('<ol>')
    expect(out).toMatch(/<li>活動組\s*<ul>\s*<li>現場協助<\/li>\s*<\/ul>\s*<\/li>/)
  })

  it('renders dividers and blockquotes', () => {
    const out = html('上面\n---\n> 引用')
    expect(out).toContain('<p>上面</p>')
    expect(out).toContain('<hr/>')
    expect(out).toMatch(/<blockquote>\s*<p>引用<\/p>\s*<\/blockquote>/)
  })

  it('keeps emoji as-is', () => {
    expect(html('🚢 出航 🎉')).toContain('🚢 出航 🎉')
  })

  it('opens allowed links in a new tab without opener access', () => {
    expect(html('[官網](https://example.com)')).toContain(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">官網</a>',
    )
    expect(html('[來信](mailto:hr@example.com)')).toContain('href="mailto:hr@example.com"')
  })

  it('still renders the legacy MIN-50 JD format', () => {
    const out = html('🚢 **第八屆招募**\n歡迎加入\n---\n・每週一次\n・兩小時\n-沒空格不是清單')
    expect(out).toContain('<strong>第八屆招募</strong><br/>')
    expect(out).toContain('<hr/>')
    expect(out).toMatch(/<ul>\s*<li>每週一次<\/li>\s*<li>兩小時<\/li>\s*<\/ul>/)
    expect(out).toContain('-沒空格不是清單')
    expect(out).not.toMatch(/<h\d/)
  })
})

describe('RichText XSS safety', () => {
  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror="alert(1)">',
    '<a href="javascript:alert(1)">x</a>',
    '<iframe src="https://evil.example.com"></iframe>',
    '<div onclick="alert(1)">x</div>',
  ])('never turns raw HTML into elements: %s', (src) => {
    const out = html(src)
    expect(out).not.toMatch(/<(script|img|iframe|div onclick|a )/i)
    expect(out).not.toMatch(/<[^>]*\son\w+=/i)
  })

  it.each([
    '[x](javascript:alert(1))',
    '[x](JAVASCRIPT:alert(1))',
    '[x](javascript&#58;alert(1))',
    '[x](&#106;avascript:alert(1))',
    '[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
    '[x](vbscript:msgbox(1))',
    '<javascript:alert(1)>',
    '[x][r]\n\n[r]: javascript:alert(1)',
  ])('drops unsafe link targets: %s', (src) => {
    const out = html(src)
    expect(out).not.toContain('<a')
    expect(out).not.toMatch(/href=/i)
  })

  it('does not render images (no remote loads from the public page)', () => {
    expect(html('![追蹤](https://evil.example.com/pixel.png)')).not.toContain('<img')
  })
})
