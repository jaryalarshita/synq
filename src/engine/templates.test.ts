import { describe, it, expect } from 'vitest'
import { SCHEMA_TEMPLATES, instantiateTemplate } from './templates'
import { generateSyntheticData } from './dataGenerator'

describe.each(SCHEMA_TEMPLATES)('template: $title', (template) => {
  const entities = instantiateTemplate(template)

  it('uses names the schema builder itself would accept', () => {
    const valid = /^[a-zA-Z_][a-zA-Z0-9_]*$/
    for (const ent of entities) {
      const names = ent.fields.map((f) => f.name.toLowerCase())
      expect(ent.name).toMatch(valid)
      expect(names.every((n) => valid.test(n) && n !== 'id')).toBe(true)
      expect(new Set(names).size).toBe(names.length)
    }
  })

  it('generates fully populated rows with valid foreign keys', () => {
    const data = generateSyntheticData(entities, 20)

    for (const ent of entities) {
      expect(data[ent.id]).toHaveLength(ent.rowCount!)
      for (const field of ent.fields) {
        for (const row of data[ent.id]) {
          expect(row[field.name]).not.toBeNull()
          if (field.type === 'foreign_key') {
            expect(data[field.referenceEntityId!].some((p) => p.id === row[field.name])).toBe(true)
          }
        }
      }
    }
  })
})

it('gives every instance fresh ids', () => {
  const [a] = instantiateTemplate(SCHEMA_TEMPLATES[0])
  const [b] = instantiateTemplate(SCHEMA_TEMPLATES[0])

  expect(a.id).not.toBe(b.id)
  expect(a.fields[0].id).not.toBe(b.fields[0].id)
})
