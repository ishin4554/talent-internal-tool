import type { FieldType } from '../../../../shared/types.ts'

/** Question types in the order the type menu lists them, with a glyph so the menu scans like Google Forms. */
export const TYPE_META: ReadonlyArray<{ type: FieldType; icon: string; label: string }> = [
  { type: 'text', icon: '—', label: '簡答' },
  { type: 'textarea', icon: '≡', label: '段落' },
  { type: 'radio', icon: '◉', label: '單選' },
  { type: 'checkboxes', icon: '☑', label: '多選' },
  { type: 'select', icon: '▾', label: '下拉選單' },
  { type: 'checkbox', icon: '✓', label: '單一勾選' },
  { type: 'email', icon: '@', label: 'Email' },
  { type: 'url', icon: '🔗', label: '網址' },
  { type: 'number', icon: '#', label: '數字' },
  { type: 'availability', icon: '▦', label: '可面試時段' },
  { type: 'section', icon: '§', label: '區段標題' },
]

export function typeMeta(type: FieldType) {
  return TYPE_META.find((m) => m.type === type) ?? TYPE_META[0]
}

/** Marker shown in front of each option: ○ single choice, ☐ multi choice, numbers for a dropdown. */
export function optionMarker(type: FieldType, i: number): string {
  if (type === 'radio') return '○'
  if (type === 'checkboxes') return '☐'
  return `${i + 1}.`
}
