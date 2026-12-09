import type { OutboxEmail } from '../shared/types.ts'

/** Human summary of what actually happened to the emails of one stage change. */
export function mailSummary(emails: OutboxEmail[]): { text: string; failed: boolean } {
  const count = (s: OutboxEmail['status']) => emails.filter((m) => m.status === s).length
  const parts = [
    count('sent') && `寄出 ${count('sent')} 封信`,
    count('logged') && `${count('logged')} 封信僅記錄（未設定寄信服務）`,
    count('failed') && `${count('failed')} 封寄送失敗（見寄信紀錄）`,
  ].filter(Boolean)
  return { text: parts.join('，'), failed: count('failed') > 0 }
}
