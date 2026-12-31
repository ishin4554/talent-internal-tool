import type { FormField } from '../../../../shared/types.ts'

/** Form-builder edits. All pure: they return a new array / field and leave the input untouched. */

export type NewFieldKind = 'question' | 'section'

const inRange = (list: readonly unknown[], i: number) => i >= 0 && i < list.length

const NONE: ReadonlySet<string> = new Set()

/** `reserved`: keys not in the list that must still not be reused (saved with answers, or held for undo). */
function nextKey(fields: readonly FormField[], reserved: ReadonlySet<string>): string {
  const used = new Set([...fields.map((f) => f.key), ...reserved])
  let n = fields.length + 1
  while (used.has(`q${n}`)) n += 1
  return `q${n}`
}

function insertAt<T>(list: readonly T[], index: number, item: T): T[] {
  return [...list.slice(0, index), item, ...list.slice(index)]
}

/** Moves the field at `from` to position `to`; returns the same array when nothing moves. */
export function moveField(fields: FormField[], from: number, to: number): FormField[] {
  if (from === to || !inRange(fields, from) || !inRange(fields, to)) return fields
  const rest = fields.filter((_, i) => i !== from)
  return insertAt(rest, to, fields[from])
}

/** Adds a blank question or section heading after `after` (-1 = at the end). */
export function insertField(fields: FormField[], after: number, kind: NewFieldKind, reserved = NONE): { next: FormField[]; index: number } {
  const index = inRange(fields, after) ? after + 1 : fields.length
  const field: FormField =
    kind === 'section'
      ? { key: nextKey(fields, reserved), label: '未命名區段', type: 'section', required: false }
      : { key: nextKey(fields, reserved), label: '未命名問題', type: 'text', required: false }
  return { next: insertAt(fields, index, field), index }
}

/** Copies a field right after itself with a fresh key. System fields cannot be copied. */
export function duplicateField(fields: FormField[], i: number, reserved = NONE): { next: FormField[]; index: number } {
  const src = fields[i]
  if (!src || src.system) return { next: fields, index: i }
  const { system: _system, ...rest } = src
  const copy: FormField = { ...rest, key: nextKey(fields, reserved), ...(src.options ? { options: [...src.options] } : {}) }
  return { next: insertAt(fields, i + 1, copy), index: i + 1 }
}

/** Removes a field. System fields (name / email) are never removed. */
export function removeField(fields: FormField[], i: number): FormField[] {
  if (!inRange(fields, i) || fields[i].system) return fields
  return fields.filter((_, j) => j !== i)
}

function nextOptionLabel(options: readonly string[]): string {
  let n = options.length + 1
  while (options.includes(`選項 ${n}`)) n += 1
  return `選項 ${n}`
}

const withOptions = (f: FormField, options: string[]): FormField => ({ ...f, options })

/** Adds a numbered option after position `after` (default: at the end). */
export function addOption(f: FormField, after?: number): FormField {
  const options = f.options ?? []
  const index = after !== undefined && inRange(options, after) ? after + 1 : options.length
  return withOptions(f, insertAt(options, index, nextOptionLabel(options)))
}

export function setOption(f: FormField, i: number, value: string): FormField {
  return withOptions(f, (f.options ?? []).map((o, j) => (j === i ? value : o)))
}

/** Removes an option; a choice question always keeps at least one. */
export function removeOption(f: FormField, i: number): FormField {
  const options = f.options ?? []
  if (options.length <= 1 || !inRange(options, i)) return f
  return withOptions(f, options.filter((_, j) => j !== i))
}

/** Moves an option one step up (-1) or down (1); returns the same field when out of range. */
export function moveOption(f: FormField, i: number, dir: -1 | 1): FormField {
  const options = f.options ?? []
  const j = i + dir
  if (!inRange(options, i) || !inRange(options, j)) return f
  return withOptions(f, options.map((o, k) => (k === i ? options[j] : k === j ? options[i] : o)))
}

/** Once anyone has applied, saved keys are frozen so stored answers keep matching their question. */
export function lockedKeys(hasCandidates: boolean, savedFields: readonly FormField[]): ReadonlySet<string> {
  return new Set(hasCandidates ? savedFields.map((f) => f.key) : [])
}

/** Where a selected card ends up after the card at `from` moved to `to`. */
export function followIndex(selected: number | null, from: number, to: number): number | null {
  if (selected === null) return null
  if (selected === from) return to
  if (from < selected && to >= selected) return selected - 1
  if (from > selected && to <= selected) return selected + 1
  return selected
}

/** Undo for removeField: puts the field back at `index` (or at the end if the list got shorter). */
export function restoreField(fields: FormField[], index: number, field: FormField): FormField[] {
  return insertAt(fields, Math.min(Math.max(index, 0), fields.length), field)
}
