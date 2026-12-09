import { describe, expect, it } from 'vitest'
import { renderTemplate } from '../shared/template.ts'

describe('renderTemplate', () => {
  it('replaces known vars and trims whitespace inside braces', () => {
    expect(renderTemplate('Hi {{ name }} / {{event}}', { name: 'A', event: 'E' })).toBe('Hi A / E')
  })
  it('leaves unknown vars empty', () => {
    expect(renderTemplate('x{{nope}}y', {})).toBe('xy')
  })
})
