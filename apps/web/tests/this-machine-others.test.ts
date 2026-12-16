/**
 * This Mac's list of the account's other machines: an answer kept is read back as the same
 * machines, each reached through this Mac by its device id; what is not a machine is dropped; a
 * second answer the same as the first changes nothing.
 */
import { expect, test } from 'bun:test'

import {
  askAtLinks,
  keepOthers,
  keptOthers,
  otherEntry,
  othersOf,
} from '../src/host/this-machine-others.ts'

const storage = (): Storage => {
  const held = new Map<string, string>()
  return {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
  } as unknown as Storage
}

const ANSWER = {
  machines: [
    {
      device: '34750f98bd59fcfc946da45aaabe933b',
      name: 'ana-laptop',
      hostname: 'ana-laptop.local',
      version: '0.9.0',
      since: '2026-12-10T09:30:00.000Z',
    },
    { device: 'not-a-device', name: 'x', hostname: '', version: '', since: '' },
  ],
}

test('an answer kept is read back, each machine by its device, through this Mac', () => {
  const kept = storage()
  expect(keepOthers(kept, ANSWER)).toBe(true)
  expect(keepOthers(kept, ANSWER)).toBe(false)
  const entries = keptOthers(kept).map(otherEntry)
  expect(entries).toEqual([
    {
      id: '34750f98bd59fcfc946da45aaabe933b',
      name: 'ana-laptop',
      detail: 'through this Mac',
      root: '',
      way: 'relay',
      version: '0.9.0',
      seen: Date.parse('2026-12-10T09:30:00Z'),
    },
  ])
})

test('a refused or empty answer keeps no machines', () => {
  const kept = storage()
  keepOthers(kept, ANSWER)
  expect(keepOthers(kept, null)).toBe(true)
  expect(keptOthers(kept)).toEqual([])
  expect(othersOf({ machines: 'no' })).toEqual([])
})

/** A store of the daemon's link and account alone, as the follower reads them. */
function daemonStore() {
  let view = {
    connection: { phase: 'starting' },
    account: { state: 'signedOut', standing: 'unknown', joining: null as unknown },
  }
  const heard = new Set<() => void>()
  const store = {
    snapshot: () => ({ view }),
    subscribe: (listener: () => void) => {
      heard.add(listener)
      return () => heard.delete(listener)
    },
  } as unknown as Parameters<typeof askAtLinks>[0]
  const set = (next: Partial<typeof view.account> & { readonly phase?: string }) => {
    const { phase, ...account } = next
    view = {
      connection: { phase: phase ?? view.connection.phase },
      account: { ...view.account, ...account },
    }
    for (const listener of heard) listener()
  }
  return { store, set }
}

test('the list is asked as the window links, and again as the machine joins its account', () => {
  const daemon = daemonStore()
  let asked = 0
  askAtLinks(daemon.store, () => {
    asked += 1
  })
  expect(asked).toBe(0)
  daemon.set({ phase: 'ready' })
  expect(asked).toBe(1)
  // A change that says nothing of the account asks nothing.
  daemon.set({})
  expect(asked).toBe(1)
  // The machine signs in, asks to join and is let in: each is a new answer to "which machines".
  daemon.set({ state: 'signedIn', joining: { code: '123456' } })
  expect(asked).toBe(2)
  daemon.set({ standing: 'member', joining: null })
  expect(asked).toBe(3)
  // A link lost asks nothing; the link back asks once.
  daemon.set({ phase: 'missing' })
  expect(asked).toBe(3)
  daemon.set({ phase: 'ready' })
  expect(asked).toBe(4)
})
