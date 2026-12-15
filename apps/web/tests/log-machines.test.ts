/** The account's computers by name from its log: the machines, not a browser's or a phone's page. */
import { expect, test } from 'bun:test'

import type { State } from '@localix-code/transport-relay'

import { computersOf } from '../src/host/log-machines.ts'

const device = (name: string, platform: string) => ({
  record: {
    name,
    platform,
    sign: new Uint8Array(),
    noise: new Uint8Array(),
    pop: new Uint8Array(),
  },
  addedSeq: 1n,
  addedBy: '',
})

test("the log's computers by name; its pages are none of them", () => {
  const state = {
    devices: new Map([
      ['a', device("okak's MacBook Pro", 'macos')],
      ['b', device('Localix Code at 127.0.0.1:5311', 'browser')],
      ['c', device('build box', 'linux')],
    ]),
  } as unknown as State
  expect(computersOf(state)).toEqual(["okak's MacBook Pro", 'build box'])
  expect(computersOf(null)).toEqual([])
})
