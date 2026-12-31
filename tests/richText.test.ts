import { describe, expect, it } from 'vitest'
import { parseInline, parseRichText } from '../shared/richText.ts'

describe('parseRichText', () => {
  it('splits paragraphs, bullet lists and dividers', () => {
    const blocks = parseRichText('🚢 第八屆招募\n歡迎加入\n\n- 活動組\n* 官網組\n---\n最後一段')
    expect(blocks).toEqual([
      { type: 'p', lines: ['🚢 第八屆招募', '歡迎加入'] },
      { type: 'ul', items: ['活動組', '官網組'] },
      { type: 'hr' },
      { type: 'p', lines: ['最後一段'] },
    ])
  })

  it('treats the legacy ・ bullet as a list item', () => {
    expect(parseRichText('・每週一次\n・兩小時')).toEqual([{ type: 'ul', items: ['每週一次', '兩小時'] }])
  })

  it('does not mistake a line starting with **bold** for a bullet', () => {
    expect(parseRichText('**我們需要的助理**\n-沒空格不是清單')).toEqual([{ type: 'p', lines: ['**我們需要的助理**', '-沒空格不是清單'] }])
  })

  it('returns nothing for blank input', () => {
    expect(parseRichText('  \n\n')).toEqual([])
  })
})

describe('parseInline', () => {
  it('marks **bold** spans and leaves unmatched markers as text', () => {
    expect(parseInline('報名 **截止 1/10** 前**')).toEqual([
      { text: '報名 ', bold: false },
      { text: '截止 1/10', bold: true },
      { text: ' 前**', bold: false },
    ])
  })
})
