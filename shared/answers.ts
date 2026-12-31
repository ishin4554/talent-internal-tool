import type { FormField } from './types.ts'

/** Human-readable answer for lists, panels and cards. */
export function formatAnswer(v: unknown): string {
  if (v === true) return '是'
  if (v === false) return '否'
  if (Array.isArray(v)) return v.map(String).join('、')
  return v === undefined || v === null ? '' : String(v)
}

/** Fields that collect an answer (sections are layout only). */
export const answerFields = (fields: FormField[]): FormField[] => fields.filter((f) => f.type !== 'section')
