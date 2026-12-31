import type { OutboxEmail } from '../shared/types.ts'

/** Human summary of what happened to the emails of one stage change or one send. */
export function mailSummary(emails: OutboxEmail[]): { text: string; failed: boolean } {
  const count = (s: OutboxEmail['status']) => emails.filter((m) => m.status === s).length
  const parts = [
    count('pending') && `${count('pending')} 封信待寄出，請到「待寄信件」確認後寄出`,
    count('sent') && `寄出 ${count('sent')} 封信`,
    count('logged') && `${count('logged')} 封信僅記錄（未設定寄信服務）`,
    count('failed') && `${count('failed')} 封寄送失敗`,
  ].filter(Boolean)
  return { text: parts.join('，'), failed: count('failed') > 0 }
}
