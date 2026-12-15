/**
 * The Mac app approves its own page itself: the one ready request by the page's own name, with
 * the code the page shows; nothing while the code is not known, the request not ready, or two
 * requests could be the page's; never another device's.
 */
import { expect, test } from 'bun:test'

import type { JoinRequestView } from '@localix-code/contracts'

import { ownRequest } from '../src/host/this-machine-approve.ts'

const MAC = 'Localix Code on a Mac'
const request = (rid: string, name: string, ready = true): JoinRequestView => ({
  rid,
  name,
  platform: 'browser',
  ready,
})

test("the page's own ready request is approved with the code it shows", () => {
  expect(ownRequest([request('r1', 'Phone'), request('r2', MAC)], MAC, 4_913)).toEqual({
    rid: 'r2',
    code: '004913',
  })
})

test('nothing while the code is not known or the request not ready', () => {
  expect(ownRequest([request('r2', MAC)], MAC, null)).toBeNull()
  expect(ownRequest([request('r2', MAC, false)], MAC, 4_913)).toBeNull()
})

test("never another device's, nor one of two that could be the page's", () => {
  expect(ownRequest([request('r1', 'Phone')], MAC, 4_913)).toBeNull()
  expect(ownRequest([request('r1', MAC), request('r2', MAC)], MAC, 4_913)).toBeNull()
})
