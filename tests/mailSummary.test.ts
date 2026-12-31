import { describe, expect, it } from 'vitest'
import type { OutboxEmail } from '../shared/types.ts'
import { mailSummary } from '../src/mailSummary.ts'

const mail = (status: OutboxEmail['status']): OutboxEmail => ({ id: status, eventId: 'e', candidateId: 'c', to: 'a@b.c', subject: 's', body: 'b', createdAt: '', status })

describe('mailSummary', () => {
  it('only counts actually delivered mail as sent', () => {
    expect(mailSummary([mail('logged')])).toEqual({ text: '1 封信僅記錄（未設定寄信服務）', failed: false })
    expect(mailSummary([mail('sent'), mail('failed')])).toEqual({ text: '寄出 1 封信，1 封寄送失敗', failed: true })
    expect(mailSummary([]).text).toBe('')
  })

  it('pending mail is reported as waiting for review', () => {
    expect(mailSummary([mail('pending'), mail('pending')]).text).toBe('2 封信待寄出，請到「待寄信件」確認後寄出')
  })
})
