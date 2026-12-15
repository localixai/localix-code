/**
 * Which machine of the account runs on this computer (`browser/here.ts`): each machine is knocked
 * on this computer's port with its own key in turn; the first whose key opens there is the one,
 * one whose port holds another key is passed over, and a port nobody answers ends the search.
 */
import { expect, test } from 'bun:test'

import type { Knock } from '../src/browser/here.ts'
import { firstHere } from '../src/browser/here.ts'
import { worthTrying } from '../src/browser/local.ts'

/** A port whose daemon holds `here`'s key, knocked as `knocked` records. */
const port = (here: string | null, knocked: string[]) => (id: string) => {
  knocked.push(id)
  const said: Knock = here === null ? 'absent' : id === here ? 'here' : 'elsewhere'
  return Promise.resolve(said)
}

test("the machine whose key opens on this computer's port is this computer", async () => {
  const knocked: string[] = []
  expect(await firstHere(['studio', 'laptop', 'server'], port('laptop', knocked))).toBe('laptop')
  expect(knocked).toEqual(['studio', 'laptop'])
  // The one passed over goes straight through the relay from now on.
  expect(worthTrying('studio')).toBe(false)
  expect(worthTrying('server')).toBe(true)
})

test('nobody answering on the port ends the search at once: no machine is here', async () => {
  const knocked: string[] = []
  expect(await firstHere(['studio', 'laptop'], port(null, knocked))).toBeNull()
  expect(knocked).toEqual(['studio'])
})

test('no machine of the account on the port, and a machine the log does not hold, is none', async () => {
  expect(await firstHere(['a', 'b'], port('other', []))).toBeNull()
  expect(await firstHere(['unlogged'], () => Promise.resolve(null))).toBeNull()
})
