import type { Answers, FormField } from './types.ts'

export type SubmissionResult =
  | { ok: true; answers: Answers }
  | { ok: false; errors: Record<string, string> }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isUrl(v: string): boolean {
  try {
    const u = new URL(v)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

type FieldCheck = { value?: Answers[string]; error?: string }

function checkField(field: FormField, raw: unknown): FieldCheck {
  if (field.type === 'checkbox') {
    const checked = raw === true || raw === 'true'
    return field.required && !checked ? { error: '必須勾選' } : { value: checked }
  }
  const text = raw === undefined || raw === null ? '' : String(raw).trim()
  if (text === '') return field.required ? { error: '必填' } : {}
  switch (field.type) {
    case 'email':
      return EMAIL.test(text) ? { value: text.toLowerCase() } : { error: 'Email 格式不正確' }
    case 'url':
      return isUrl(text) ? { value: text } : { error: '網址需以 http(s):// 開頭' }
    case 'number':
      return Number.isFinite(Number(text)) ? { value: Number(text) } : { error: '請輸入數字' }
    case 'select':
      return field.options?.includes(text) ? { value: text } : { error: '請從選項中選擇' }
    default:
      return text.length > 5000 ? { error: '內容過長' } : { value: text }
  }
}

/** Validate a public form submission against the event's form definition; unknown keys are dropped. */
export function validateSubmission(fields: FormField[], input: Record<string, unknown>): SubmissionResult {
  const answers: Answers = {}
  const errors: Record<string, string> = {}
  for (const field of fields) {
    const r = checkField(field, input[field.key])
    if (r.error) errors[field.key] = r.error
    else if (r.value !== undefined) answers[field.key] = r.value
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, answers }
}
