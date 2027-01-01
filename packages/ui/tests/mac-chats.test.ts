/** Which chats may use the Mac's apps: the person's word of each, kept, and a new chat's word going along as it gets its name. */
import { afterAll, beforeEach, expect, test } from 'bun:test'

const store = new Map<string, string>()
const had = globalThis.localStorage
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  },
})
afterAll(() => void Object.assign(globalThis, { localStorage: had }))

const { beginsWithMac, carryMac, letMac, macSaid } = await import('../src/wing/mac-chats.ts')

beforeEach(() => {
  for (const chat of ['a', 'b', 'draft']) letMac(chat, false)
})

test('a chat nobody spoke of is neither let nor refused, and each has its own word', () => {
  expect(macSaid('new')).toBeNull()
  letMac('a', true)
  expect([macSaid('a'), macSaid('b')]).toEqual([true, false])
  expect(store.get('localix.mac-chats')).toContain('["a",true]')
})

test('one begun in Wing may, but not after a no', () => {
  beginsWithMac('wing')
  beginsWithMac('b')
  expect([macSaid('wing'), macSaid('b')]).toEqual([true, false])
})

test('a new chat’s word goes to the chat it becomes, and the next new one has none', () => {
  letMac('draft', true)
  carryMac('draft', 'real')
  expect([macSaid('real'), macSaid('draft')]).toEqual([true, null])
})
