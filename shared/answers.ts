import { formatSlotRanges } from './availability.ts'
import type { FormField } from './types.ts'

/** Human-readable answer for lists, panels and cards. */
export function formatAnswer(v: unknown): string {
  if (v === true) return '是'
  if (v === false) return '否'
  if (Array.isArray(v)) return v.map(String).join('、')
  return v === undefined || v === null ? '' : String(v)
}

/** Like formatAnswer, but a time question shows merged ranges ("1/18（一）19:00–20:30") instead of slot ids. */
export function formatFieldAnswer(field: FormField, v: unknown): string {
  if (field.type === 'availability' && field.availability && Array.isArray(v)) return formatSlotRanges(field.availability, v.map(String))
  return formatAnswer(v)
}

/** Fields that collect an answer (sections are layout only). */
export const answerFields = (fields: FormField[]): FormField[] => fields.filter((f) => f.type !== 'section')
