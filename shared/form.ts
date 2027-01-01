import { defaultAvailability, MAX_PICKS, sanitizeSlots, taiwanToday } from './availability.ts'
import { isPlainEmail, normalizeEmail } from './mailSafety.ts'
import { type Answers, type FieldType, type FormField, OPTION_TYPES } from './types.ts'

export type SubmissionResult =
  | { ok: true; answers: Answers }
  | { ok: false; errors: Record<string, string> }

function isUrl(v: string): boolean {
  try {
    const u = new URL(v)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

type FieldCheck = { value?: Answers[string]; error?: string }

/** Multi-select: only known options, deduped, in option order. */
function checkMulti(field: FormField, raw: unknown): FieldCheck {
  const picked = raw === undefined || raw === null || raw === '' ? [] : raw
  if (!Array.isArray(picked) || !picked.every((v) => typeof v === 'string')) return { error: '答案格式不正確' }
  const options = field.options ?? []
  if (!picked.every((v) => options.includes(v))) return { error: '請從選項中選擇' }
  const value = options.filter((o) => picked.includes(o))
  if (field.requireAll && value.length < options.length) return { error: '每一項都需要勾選' }
  if (value.length === 0) return field.required ? { error: '至少勾選一項' } : {}
  return { value }
}

/** Time question: slot ids inside the configured range, deduped and sorted. */
function checkSlots(field: FormField, raw: unknown): FieldCheck {
  const picked = raw === undefined || raw === null || raw === '' ? [] : raw
  if (!Array.isArray(picked) || picked.length > MAX_PICKS || !picked.every((v) => typeof v === 'string')) return { error: '答案格式不正確' }
  if (picked.length === 0) return field.required ? { error: '至少選一個時段' } : {}
  if (!field.availability) return { error: '這題的時段還沒設定好' }
  const clean = sanitizeSlots(field.availability, picked)
  if (!clean.ok) return { error: clean.error }
  if (clean.value.length === 0) return field.required ? { error: '至少選一個時段' } : {}
  return { value: clean.value }
}

function checkField(field: FormField, raw: unknown): FieldCheck {
  if (field.type === 'section') return {}
  if (field.type === 'checkboxes') return checkMulti(field, raw)
  if (field.type === 'availability') return checkSlots(field, raw)
  if (field.type === 'checkbox') {
    const checked = raw === true || raw === 'true'
    return field.required && !checked ? { error: '必須勾選' } : { value: checked }
  }
  const text = raw === undefined || raw === null ? '' : String(raw).trim()
  if (text === '') return field.required ? { error: '必填' } : {}
  switch (field.type) {
    case 'email': {
      // The applicant's address becomes a recipient of mail we send automatically: only one plain address is accepted.
      const email = normalizeEmail(text)
      return isPlainEmail(email) ? { value: email } : { error: 'Email 格式不正確' }
    }
    case 'url':
      return isUrl(text) ? { value: text } : { error: '網址需以 http(s):// 開頭' }
    case 'number':
      return Number.isFinite(Number(text)) ? { value: Number(text) } : { error: '請輸入數字' }
    case 'select':
    case 'radio':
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

/**
 * Switching a field's type keeps only the settings the new type understands. A new time question starts from
 * five evenings a week after `today` (Taiwan date).
 */
export function changeFieldType(f: FormField, type: FieldType, today = taiwanToday()): FormField {
  const { options, requireAll: _requireAll, availability, ...rest } = f
  const withOptions = OPTION_TYPES.includes(type) ? { options: options?.length ? options : ['選項 1'] } : {}
  const withSlots = type === 'availability' ? { availability: availability ?? defaultAvailability(today) } : {}
  return { ...rest, ...withOptions, ...withSlots, type, required: type === 'section' ? false : f.required }
}
