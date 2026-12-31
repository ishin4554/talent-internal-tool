import { describe, expect, it } from 'vitest'
import type { FormField } from '../shared/types.ts'
import {
  addOption,
  duplicateField,
  followIndex,
  insertField,
  lockedKeys,
  moveField,
  moveOption,
  removeField,
  removeOption,
  restoreField,
  setOption,
} from '../src/pages/settings/form/formOps.ts'

const name: FormField = { key: 'name', label: '姓名', type: 'text', required: true, system: true }
const email: FormField = { key: 'email', label: 'Email', type: 'email', required: true, system: true }
const team: FormField = { key: 'team', label: '組別', type: 'radio', required: true, options: ['活動組', '官網組'] }
const why: FormField = { key: 'why', label: '動機', type: 'textarea', required: false }
const fields = [name, email, team, why]
const keys = (fs: FormField[]) => fs.map((f) => f.key)

describe('moveField', () => {
  it('moves a field down and up without mutating the input', () => {
    expect(keys(moveField(fields, 2, 3))).toEqual(['name', 'email', 'why', 'team'])
    expect(keys(moveField(fields, 3, 0))).toEqual(['why', 'name', 'email', 'team'])
    expect(keys(fields)).toEqual(['name', 'email', 'team', 'why'])
  })

  it('lets system fields move too', () => {
    expect(keys(moveField(fields, 0, 3))).toEqual(['email', 'team', 'why', 'name'])
  })

  it('returns the same array when out of bounds or not moving', () => {
    expect(moveField(fields, 0, -1)).toBe(fields)
    expect(moveField(fields, 3, 4)).toBe(fields)
    expect(moveField(fields, 2, 2)).toBe(fields)
  })
})

describe('insertField', () => {
  it('inserts a question right after the selected field with a unique key', () => {
    const { next, index } = insertField(fields, 1, 'question')
    expect(index).toBe(2)
    expect(next[2]).toMatchObject({ label: '未命名問題', type: 'text', required: false })
    expect(new Set(keys(next)).size).toBe(next.length)
    expect(keys(next.slice(3))).toEqual(['team', 'why'])
  })

  it('appends when nothing is selected', () => {
    const { next, index } = insertField(fields, -1, 'question')
    expect(index).toBe(4)
    expect(next).toHaveLength(5)
  })

  it('inserts a section heading', () => {
    const { next, index } = insertField(fields, 3, 'section')
    expect(next[index]).toMatchObject({ type: 'section', label: '未命名區段', required: false })
  })

  it('never reuses a reserved key (saved with answers, or held for undo)', () => {
    const shorter = [name, email]
    expect(insertField(shorter, -1, 'question').next[2].key).toBe('q3')
    expect(insertField(shorter, -1, 'question', new Set(['q3'])).next[2].key).toBe('q4')
    expect(duplicateField(fields, 3, new Set(['q5'])).next[4].key).toBe('q6')
  })

  it('picks a key not already used', () => {
    const taken: FormField[] = [...fields, { ...why, key: 'q5' }, { ...why, key: 'q6' }]
    const { next, index } = insertField(taken, -1, 'question')
    expect(next[index].key).toBe('q7')
  })
})

describe('duplicateField', () => {
  it('copies a field right after itself with a new key', () => {
    const { next, index } = duplicateField(fields, 2)
    expect(index).toBe(3)
    expect(next[3]).toMatchObject({ label: '組別', type: 'radio', options: ['活動組', '官網組'] })
    expect(next[3].key).not.toBe('team')
    expect(new Set(keys(next)).size).toBe(next.length)
  })

  it('does not share the options array with the original', () => {
    const { next, index } = duplicateField(fields, 2)
    expect(next[index].options).not.toBe(team.options)
  })

  it('refuses to copy a system field', () => {
    const r = duplicateField(fields, 0)
    expect(r.next).toBe(fields)
    expect(r.index).toBe(0)
  })
})

describe('removeField', () => {
  it('removes a normal field', () => {
    expect(keys(removeField(fields, 2))).toEqual(['name', 'email', 'why'])
  })

  it('never removes a system field', () => {
    expect(removeField(fields, 1)).toBe(fields)
  })
})

describe('option editing', () => {
  it('adds a numbered option after a given position', () => {
    expect(addOption(team, 0).options).toEqual(['活動組', '選項 3', '官網組'])
    expect(addOption(team).options).toEqual(['活動組', '官網組', '選項 3'])
  })

  it('numbers new options past existing defaults', () => {
    const f = { ...team, options: ['選項 1', '選項 3'] }
    expect(addOption(f).options?.at(-1)).toBe('選項 4')
  })

  it('edits, removes and moves options immutably', () => {
    expect(setOption(team, 1, '網站組').options).toEqual(['活動組', '網站組'])
    expect(removeOption(team, 0).options).toEqual(['官網組'])
    expect(moveOption(team, 1, -1).options).toEqual(['官網組', '活動組'])
    expect(team.options).toEqual(['活動組', '官網組'])
  })

  it('keeps at least one option and ignores out-of-range moves', () => {
    const one = { ...team, options: ['唯一'] }
    expect(removeOption(one, 0)).toBe(one)
    expect(moveOption(team, 0, -1)).toBe(team)
    expect(moveOption(team, 1, 1)).toBe(team)
  })
})

describe('lockedKeys', () => {
  it('locks saved keys once the event has applicants', () => {
    expect([...lockedKeys(true, fields)]).toEqual(['name', 'email', 'team', 'why'])
  })

  it('locks nothing before anyone applies', () => {
    expect(lockedKeys(false, fields).size).toBe(0)
  })
})

describe('followIndex', () => {
  it('follows the moved card itself', () => {
    expect(followIndex(2, 2, 0)).toBe(0)
  })
  it('shifts a card that the move jumped over', () => {
    expect(followIndex(1, 3, 0)).toBe(2)
    expect(followIndex(2, 0, 3)).toBe(1)
  })
  it('leaves untouched cards and no selection alone', () => {
    expect(followIndex(0, 2, 3)).toBe(0)
    expect(followIndex(null, 2, 3)).toBe(null)
  })
})

describe('restoreField', () => {
  it('puts a deleted field back where it was', () => {
    expect(keys(restoreField(removeField(fields, 2), 2, team))).toEqual(keys(fields))
  })
  it('clamps to the end when the list got shorter', () => {
    expect(keys(restoreField([name], 5, team))).toEqual(['name', 'team'])
  })
})
