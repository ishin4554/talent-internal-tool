import { OPTION_TYPES, type RecruitEvent } from './types.ts'

export type EventInput = Omit<RecruitEvent, 'id' | 'createdAt'>

const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/

function duplicates(ids: string[]): string[] {
  return ids.filter((id, i) => ids.indexOf(id) !== i)
}

/** Returns human-readable config problems; empty array means valid. */
export function validateEventConfig(e: EventInput): string[] {
  const errors: string[] = []
  const stageIds = new Set(e.stages.map((s) => s.id))
  if (!e.title.trim()) errors.push('事件名稱必填')
  if (!Number.isInteger(e.headcount) || e.headcount < 1) errors.push('招募人數需為正整數')
  if (e.stages.length === 0) errors.push('至少需要一個狀態')
  const nameField = e.formFields.find((f) => f.key === 'name')
  const emailField = e.formFields.find((f) => f.key === 'email')
  if (!nameField?.required || nameField.type !== 'text') errors.push('報名表需包含必填的 name（短文字）欄位')
  if (!emailField?.required || emailField.type !== 'email') errors.push('報名表需包含必填的 email（Email）欄位')
  for (const d of duplicates(e.transitions.map((t) => `${t.from}→${t.to}`))) errors.push(`狀態切換重複：${d}`)
  for (const d of duplicates(e.formFields.map((f) => f.key))) errors.push(`欄位 key 重複：${d}`)
  for (const d of duplicates(e.stages.map((s) => s.id))) errors.push(`狀態 id 重複：${d}`)
  for (const f of e.formFields) {
    if (!OPTION_TYPES.includes(f.type)) continue
    const options = f.options ?? []
    if (options.length === 0) errors.push(`「${f.label}」需至少一個選項`)
    for (const d of new Set(duplicates(options))) errors.push(`「${f.label}」選項重複：${d}`)
  }
  for (const s of e.stages) {
    if (!s.name.trim()) errors.push('狀態名稱不可空白')
    for (const c of s.criteria) {
      if (!c.label.trim() || !Number.isInteger(c.max) || c.max < 1) errors.push(`「${s.name}」打分項目設定不正確`)
    }
  }
  for (const t of e.transitions) {
    if (!stageIds.has(t.from) || !stageIds.has(t.to)) errors.push('狀態切換指向不存在的狀態')
    else if (t.from === t.to) errors.push('狀態切換的起訖不可相同')
    for (const a of t.actions) {
      if (a.recipient !== 'custom') continue
      const to = (a.customTo ?? '').split(',').map((s) => s.trim()).filter(Boolean)
      if (to.length === 0) errors.push('寄信動作缺少收件人')
      else if (!to.every((addr) => EMAIL.test(addr))) errors.push('寄信動作的收件人 Email 格式不正確')
    }
  }
  return errors
}
