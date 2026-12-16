/**
 * A server of this phone whose localixd is older than the page needs: where the app's update
 * channel offers a newer localixd, the chat's Install brings it in and the chat connects again
 * once the server runs; where it offers none, the problem says so in the phone's words, with
 * nothing to press that would do nothing.
 */
import { expect, test } from 'bun:test'

import type { PhoneServer, Problem } from '@localix-code/contracts'

import { NO_NEWER, tooOldWay, updateLocalixd } from '../src/host/phone/too-old.ts'

const SERVER: PhoneServer = {
  id: 's1',
  name: 'This phone',
  agents: ['claude'],
  port: 4100,
  phase: 'running',
  why: null,
  job: null,
  installed: true,
  versions: {
    ubuntu: '24.04',
    node: '22.12.0',
    localixd: '0.9.0',
    system: null,
    agents: {},
    refused: null,
  },
  offer: { layers: [], urgent: false },
  waiting: false,
}

const NEWER: PhoneServer = {
  ...SERVER,
  offer: {
    layers: [
      {
        layer: 'localixd',
        agent: null,
        from: '0.9.0',
        to: '0.10.0',
        urgent: false,
        refused: false,
      },
    ],
    urgent: false,
  },
}

const TOO_OLD: Problem = {
  title: 'localixd 0.9.0 is older than this client needs',
  detail: 'Update the one that is older.',
  actions: ['install', 'logs'],
}

test('a too-old localixd the app has a newer one for is updated by Install', () => {
  expect(tooOldWay(NEWER, TOO_OLD)).toBe('install')
})

test('a too-old localixd the app has none newer for is said so, in the phone’s words', () => {
  expect(tooOldWay(SERVER, TOO_OLD)).toBe('none-newer')
  expect(NO_NEWER).not.toContain('by hand')
})

test('another problem, or none, is not the phone’s to mend', () => {
  expect(tooOldWay(NEWER, null)).toBe(null)
  expect(tooOldWay(NEWER, { ...TOO_OLD, actions: ['retry'] })).toBe(null)
  expect(tooOldWay(undefined, TOO_OLD)).toBe(null)
})

test('Install updates the server’s localixd, then the chat connects once it runs', async () => {
  const done: string[] = []
  await updateLocalixd(
    {
      update: async (id, layer) => void done.push(`update ${id} ${layer}`),
      ready: async (id) => {
        done.push(`ready ${id}`)
        return { port: 4100, token: 't' }
      },
    },
    's1',
    () => done.push('retry'),
  )
  expect(done).toEqual(['update s1 localixd', 'ready s1', 'retry'])
})
