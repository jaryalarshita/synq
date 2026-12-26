import { describe, it, expect, afterEach, vi } from 'vitest'
import { faker } from '@faker-js/faker'
import { getGenerationOrder, generateSyntheticData } from './dataGenerator'
import type { Entity, SchemaField } from '../store/useSynqStore'

function field(overrides: Partial<SchemaField> & Pick<SchemaField, 'name' | 'type'>): SchemaField {
  return { id: crypto.randomUUID(), ...overrides }
}

function entity(name: string, fields: SchemaField[] = []): Entity {
  return { id: crypto.randomUUID(), name, fields }
}

describe('getGenerationOrder', () => {
  it('orders a parent entity before a child that references it via foreign key', () => {
    const users = entity('Users')
    const orders = entity('Orders', [
      field({ name: 'userId', type: 'foreign_key', referenceEntityId: users.id })
    ])

    const order = getGenerationOrder([orders, users]) // deliberately given child-first

    expect(order.map((e) => e.id)).toEqual([users.id, orders.id])
  })

  it('includes every entity exactly once when there are no relations', () => {
    const a = entity('A')
    const b = entity('B')
    const c = entity('C')

    const order = getGenerationOrder([a, b, c])

    expect(order.map((e) => e.id).sort()).toEqual([a.id, b.id, c.id].sort())
  })

  it('throws a descriptive error on a circular foreign key reference', () => {
    const a = entity('A')
    const b = entity('B')
    a.fields.push(field({ name: 'bId', type: 'foreign_key', referenceEntityId: b.id }))
    b.fields.push(field({ name: 'aId', type: 'foreign_key', referenceEntityId: a.id }))

    expect(() => getGenerationOrder([a, b])).toThrow(/Circular reference detected/)
  })

  it('throws on a self-referencing foreign key', () => {
    const a = entity('A')
    a.fields.push(field({ name: 'parentId', type: 'foreign_key', referenceEntityId: a.id }))

    expect(() => getGenerationOrder([a])).toThrow(/Circular reference detected/)
  })
})

describe('generateSyntheticData', () => {
  it('returns an empty object when there are no entities', () => {
    expect(generateSyntheticData([], 10)).toEqual({})
  })

  it('generates the requested number of records per entity, each with a uuid id', () => {
    const users = entity('Users', [field({ name: 'email', type: 'email' })])

    const data = generateSyntheticData([users], 25)

    expect(data[users.id]).toHaveLength(25)
    for (const row of data[users.id]) {
      expect(row.id).toMatch(/^[0-9a-f-]{36}$/i)
      expect(row.email).toEqual(expect.any(String))
    }
  })

  it('resolves foreign keys to an id that actually exists in the parent table', () => {
    const users = entity('Users')
    const orders = entity('Orders', [
      field({ name: 'userId', type: 'foreign_key', referenceEntityId: users.id })
    ])

    const data = generateSyntheticData([users, orders], 10)

    const userIds = new Set(data[users.id].map((u) => u.id))
    for (const order of data[orders.id]) {
      expect(userIds.has(order.userId)).toBe(true)
    }
  })

  it('only produces enum values from the configured options', () => {
    const options = ['admin', 'manager', 'user']
    const users = entity('Users', [field({ name: 'role', type: 'enum', options })])

    const data = generateSyntheticData([users], 30)

    for (const row of data[users.id]) {
      expect(options).toContain(row.role)
    }
  })

  it('produces boolean values for boolean fields', () => {
    const users = entity('Users', [field({ name: 'isActive', type: 'boolean' })])

    const data = generateSyntheticData([users], 10)

    for (const row of data[users.id]) {
      expect(typeof row.isActive).toBe('boolean')
    }
  })

  it('produces ages within the 18-80 range for a number field named "age"', () => {
    const users = entity('Users', [field({ name: 'age', type: 'number' })])

    const data = generateSyntheticData([users], 50)

    for (const row of data[users.id]) {
      expect(row.age).toBeGreaterThanOrEqual(18)
      expect(row.age).toBeLessThanOrEqual(80)
    }
  })

  it('applies a uniform distribution to a number field, overriding name heuristics', () => {
    // Named "age" so the 18-80 heuristic would otherwise apply.
    const users = entity('Users', [
      field({ name: 'age', type: 'number', distribution: { kind: 'uniform', min: 200, max: 300 } })
    ])

    const data = generateSyntheticData([users], 100)

    for (const row of data[users.id]) {
      expect(row.age).toBeGreaterThanOrEqual(200)
      expect(row.age).toBeLessThanOrEqual(300)
      expect(Number.isInteger(row.age)).toBe(true)
    }
  })

  it('clusters a normal-distributed number field around its mean', () => {
    const users = entity('Users', [
      field({ name: 'score', type: 'number', distribution: { kind: 'normal', mean: 500, stdDev: 20 } })
    ])

    const rows = generateSyntheticData([users], 500)[users.id]
    const mean = rows.reduce((sum, r) => sum + r.score, 0) / rows.length

    expect(mean).toBeGreaterThan(490)
    expect(mean).toBeLessThan(510)
  })

  it('keeps two decimal places for a distributed currency field', () => {
    const products = entity('Products', [
      field({ name: 'price', type: 'currency', distribution: { kind: 'uniform', min: 10, max: 20 } })
    ])

    for (const row of generateSyntheticData([products], 50)[products.id]) {
      expect(row.price).toBeGreaterThanOrEqual(10)
      expect(row.price).toBeLessThanOrEqual(20)
      expect(Math.round(row.price * 100)).toBeCloseTo(row.price * 100, 6)
    }
  })

  it('respects enum weights, favouring the heavily weighted option', () => {
    const users = entity('Users', [
      field({ name: 'role', type: 'enum', options: ['admin', 'user'], weights: [95, 5] })
    ])

    const rows = generateSyntheticData([users], 1000)[users.id]
    const adminShare = rows.filter((r) => r.role === 'admin').length / rows.length

    expect(adminShare).toBeGreaterThan(0.88)
    expect(adminShare).toBeLessThan(0.99)
  })

  it('never emits a zero-weighted enum option', () => {
    const users = entity('Users', [
      field({ name: 'tier', type: 'enum', options: ['free', 'pro', 'legacy'], weights: [50, 50, 0] })
    ])

    const rows = generateSyntheticData([users], 300)[users.id]
    expect(rows.some((r) => r.tier === 'legacy')).toBe(false)
  })

  it('generates strings matching a configured regex pattern', () => {
    const users = entity('Users', [
      field({ name: 'sku', type: 'string', pattern: '[A-Z]{3}-[0-9]{4}' })
    ])

    for (const row of generateSyntheticData([users], 30)[users.id]) {
      expect(row.sku).toMatch(/^[A-Z]{3}-[0-9]{4}$/)
    }
  })

  it('returns null rather than throwing when a regex pattern is invalid', () => {
    const users = entity('Users', [field({ name: 'code', type: 'string', pattern: '[unclosed' })])

    const rows = generateSyntheticData([users], 5)[users.id]
    expect(rows.every((r) => r.code === null)).toBe(true)
  })

  it('propagates the circular reference error instead of generating data', () => {
    const a = entity('A')
    const b = entity('B')
    a.fields.push(field({ name: 'bId', type: 'foreign_key', referenceEntityId: b.id }))
    b.fields.push(field({ name: 'aId', type: 'foreign_key', referenceEntityId: a.id }))

    expect(() => generateSyntheticData([a, b], 5)).toThrow(/Circular reference detected/)
  })
})

describe('generateSyntheticData — name heuristics', () => {
  function sample(entityName: string, fieldName: string, type: SchemaField['type'] = 'string') {
    const ent = entity(entityName, [field({ name: fieldName, type })])
    return generateSyntheticData([ent], 40)[ent.id].map((row) => row[fieldName])
  }

  it('does not match keywords buried inside other words', () => {
    // "hotel" contains "tel" but is not a phone number
    expect(sample('Bookings', 'hotel').some((v) => /\d{3}.*\d{4}/.test(v))).toBe(false)
    expect(sample('Stats', 'percentage', 'number').every((v) => v >= 0 && v <= 100)).toBe(true)
  })

  it('generates cities, not street addresses, for city fields', () => {
    expect(sample('Users', 'city').some((v) => /\d/.test(v))).toBe(false)
  })

  it('generates product names from the field or the table name', () => {
    const products = new Set(faker.definitions.commerce.product_name.product)
    const isProduct = (v: string) => [...products].some((p) => v.endsWith(p))

    expect(sample('Orders', 'product_name').every(isProduct)).toBe(true)
    expect(sample('Orders', 'productName').every(isProduct)).toBe(true)
    expect(sample('Products', 'name').every(isProduct)).toBe(true)
  })

  it('generates file names with an extension', () => {
    expect(sample('Uploads', 'file_name').every((v) => /\.\w+$/.test(v))).toBe(true)
  })
})

describe('generateSyntheticData — seed and row counts', () => {
  const users = entity('Users', [
    field({ name: 'full_name', type: 'string' }),
    field({ name: 'joined', type: 'date' }),
    field({ name: 'sku', type: 'string', pattern: '[A-Z]{5}' }),
    field({ name: 'role', type: 'enum', options: ['a', 'b'], weights: [1, 1] }),
    field({ name: 'score', type: 'number', distribution: { kind: 'normal', mean: 500, stdDev: 90 } })
  ])
  const orders = entity('Orders', [
    field({ name: 'userId', type: 'foreign_key', referenceEntityId: users.id })
  ])

  afterEach(() => {
    vi.useRealTimers()
  })

  it('repeats every value for the same seed, even on a different day', () => {
    vi.useFakeTimers({ now: new Date('2026-03-01') })
    const first = generateSyntheticData([users, orders], 30, { seed: 42 })
    vi.setSystemTime(new Date('2027-09-15'))

    expect(generateSyntheticData([users, orders], 30, { seed: 42 })).toEqual(first)
    expect(generateSyntheticData([users, orders], 30, { seed: 43 })).not.toEqual(first)
  })

  it('goes back to random data once the seed is removed', () => {
    generateSyntheticData([users], 5, { seed: 42 })
    const a = generateSyntheticData([users], 5)
    generateSyntheticData([users], 5, { seed: 42 })
    const b = generateSyntheticData([users], 5)

    expect(a).not.toEqual(b)
  })

  it('treats 0 as a real seed', () => {
    expect(generateSyntheticData([users], 5, { seed: 0 })).toEqual(
      generateSyntheticData([users], 5, { seed: 0 })
    )
  })

  it('uses a table\'s own row count over the default', () => {
    const data = generateSyntheticData([{ ...users, rowCount: 3 }, orders], 8)

    expect(data[users.id]).toHaveLength(3)
    expect(data[orders.id]).toHaveLength(8)
  })
})
