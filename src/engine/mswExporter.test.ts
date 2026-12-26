import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import { http, HttpResponse, delay } from 'msw'
import type { RequestHandler } from 'msw'
import { setupServer } from 'msw/node'
import { generateMswHandlers } from './mswExporter'
import { simulateApiRequest } from './mockApiServer'
import { DEFAULT_CHAOS_CONFIG } from '../store/useSynqStore'
import type { ChaosConfig, Entity } from '../store/useSynqStore'

const users: Entity = {
  id: 'e-users',
  name: 'Users',
  fields: [
    { id: 'f1', name: 'email', type: 'email' },
    { id: 'f2', name: 'role', type: 'enum', options: ['admin', 'user'] },
    { id: 'f3', name: 'age', type: 'number' },
    { id: 'f4', name: 'active', type: 'boolean' },
    { id: 'f5', name: 'bio', type: 'string' }
  ]
}
const orders: Entity = {
  id: 'e-orders',
  name: 'Orders',
  fields: [{ id: 'f6', name: 'userId', type: 'foreign_key', referenceEntityId: users.id }]
}
const entities = [users, orders]

// The bio would break the file if values were not escaped properly
const makeData = () => ({
  [users.id]: [
    { id: 'u1', email: 'ada@x.com', role: 'admin', age: 30, active: true, bio: 'It\'s `${1}` "q" \\ \n</script>' },
    { id: 'u2', email: 'bob@x.com', role: 'user', age: 25, active: false, bio: 'hi' },
    { id: 'u3', email: 'cy@x.com', role: 'user', age: 40, active: true, bio: 'yo' }
  ],
  [orders.id]: [{ id: 'o1', userId: 'u1' }]
})

const instant: ChaosConfig = { enabled: true, latencyMin: 0, latencyMax: 0, errorRates: { 500: 0, 429: 0, 404: 0 } }

/** Runs the generated module, supplying its one import by hand. */
function loadHandlers(chaos: ChaosConfig): RequestHandler[] {
  const source = generateMswHandlers(entities, makeData(), chaos)
    .replace(/^import .* from 'msw'$/m, '')
    .replace('export const handlers', 'const handlers')
  return new Function('http', 'HttpResponse', 'delay', `${source}\nreturn handlers`)(http, HttpResponse, delay)
}

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  vi.restoreAllMocks()
})
afterAll(() => server.close())

async function viaMsw(method: string, path: string, body?: string) {
  const res = await fetch(new URL(path, location.href), { method, body })
  return { status: res.status, data: await res.json() }
}

const valid = { email: 'd@x.com', role: 'user', age: 20, active: true, bio: 'x' }

describe('generateMswHandlers — same answers as the sandbox', () => {
  it.each<[string, string, unknown?]>([
    ['GET', '/api/users'],
    ['GET', '/api/users/u2'],
    ['GET', '/api/users/missing'],
    ['GET', '/api/users?search=ADA'],
    ['GET', '/api/users?ROLE=user&limit=1&page=2'],
    ['GET', '/api/users?role=user&nonsense=1'],
    ['GET', '/api/users?limit=abc'],
    ['POST', '/api/users', valid],
    ['POST', '/api/users', { ...valid, extra: 'dropped' }],
    ['POST', '/api/users', { email: 'nope', role: 'boss', age: 'x', active: 'yes' }],
    ['POST', '/api/users', null],
    ['POST', '/api/users', []],
    ['POST', '/api/users/u1', valid],
    ['POST', '/api/orders', { userId: 'u2' }],
    ['POST', '/api/orders', { userId: 'ghost' }],
    ['DELETE', '/api/users']
  ])('%s %s %j', async (method, path, body) => {
    server.use(...loadHandlers(instant))
    const payload = body === undefined ? undefined : JSON.stringify(body)

    const actual = await viaMsw(method, path, payload)
    const expected = await simulateApiRequest(
      method as 'GET', path, payload, entities, makeData(), vi.fn(), { chaos: instant }
    )

    expect(actual.status).toBe(expected.status)
    if (actual.status === 200) expect(actual.data).toEqual(expected.data)
    if (actual.status === 201) expect({ ...actual.data, id: '' }).toEqual({ ...expected.data, id: '' })
    if (expected.data.details) {
      expect(Object.keys(actual.data.details)).toEqual(Object.keys(expected.data.details))
    }
  })
})

describe('generateMswHandlers — behaviour', () => {
  it('returns a created record from later requests', async () => {
    server.use(...loadHandlers(instant))

    const created = await viaMsw('POST', '/api/users', JSON.stringify(valid))

    expect((await viaMsw('GET', `/api/users/${created.data.id}`)).data).toEqual(created.data)
    expect((await viaMsw('GET', '/api/users')).data).toHaveLength(4)
  })

  it('injects each failure in its own slice of the configured rates', async () => {
    server.use(...loadHandlers({ ...instant, errorRates: { 500: 10, 429: 5, 404: 5 } }))
    const random = vi.spyOn(Math, 'random')

    for (const [roll, status] of [[0.05, 500], [0.12, 429], [0.17, 404], [0.5, 200]]) {
      random.mockReturnValue(roll)
      expect((await viaMsw('GET', '/api/users')).status).toBe(status)
    }
  })

  it('does not create a record when the request fails', async () => {
    server.use(...loadHandlers({ ...instant, errorRates: { 500: 50, 429: 0, 404: 0 } }))
    const random = vi.spyOn(Math, 'random').mockReturnValue(0)
    expect((await viaMsw('POST', '/api/users', JSON.stringify(valid))).status).toBe(500)

    random.mockReturnValue(0.9)
    expect((await viaMsw('GET', '/api/users')).data).toHaveLength(3)
  })

  it('writes the chaos settings only when chaos is enabled', () => {
    const chaos = { ...instant, latencyMax: 2000, errorRates: { 500: 30, 429: 0, 404: 0 } }

    expect(generateMswHandlers(entities, makeData(), chaos)).toContain('{ min: 0, max: 2000 }')
    const off = generateMswHandlers(entities, makeData(), { ...chaos, enabled: false })
    expect(off).toContain(`{ min: ${DEFAULT_CHAOS_CONFIG.latencyMin}, max: ${DEFAULT_CHAOS_CONFIG.latencyMax} }`)
    expect(off).toContain('{ 500: 0, 429: 0, 404: 0 }')
  })
})
