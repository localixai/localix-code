/**
 * A chat on a server of this phone that the person stopped, or that failed: what the cover over
 * the chat says, and that a server installing, starting or running has none.
 */
import { expect, test } from 'bun:test'

import type { PhoneServer as LocalServer } from '@localix-code/contracts'
import { coverOf, reconnects } from '../src/servers/server-words.ts'

function server(phase: LocalServer['phase'], why: string | null = null): LocalServer {
  return {
    id: 's1',
    name: 'This phone',
    agents: [],
    port: null,
    phase,
    why,
    job: null,
    installed: true,
    versions: {
      ubuntu: null,
      node: null,
      localixd: null,
      system: null,
      agents: {},
      refused: null,
    },
    offer: { layers: [], urgent: false },
    waiting: false,
  }
}

test('a stopped server says so and offers Start', () => {
  expect(coverOf(server('stopped'))).toEqual({ title: 'This phone is stopped', why: null })
})

test('a failed server says why', () => {
  expect(coverOf(server('failed', 'proot exited'))).toEqual({
    title: 'This phone stopped',
    why: 'proot exited',
  })
})

test('a server on its way or running has no cover', () => {
  for (const phase of ['installing', 'starting', 'running', 'stopping'] as const) {
    expect(coverOf(server(phase))).toBeNull()
  }
})

test('a server that runs again brings back a chat that gave up on it, and only that one', () => {
  // Started from the cover, the server's sheet or by itself: the chat must not stay on a screen
  // saying localixd keeps stopping while it runs.
  expect(reconnects('running', 'failed')).toBe(true)
  expect(reconnects('running', 'stopped')).toBe(true)
  expect(reconnects('running', 'missing')).toBe(true)
  // A chat connected or still connecting is left to itself.
  expect(reconnects('running', 'ready')).toBe(false)
  expect(reconnects('running', 'starting')).toBe(false)
  // Nothing to reach while the server is not running.
  expect(reconnects('starting', 'failed')).toBe(false)
  expect(reconnects('failed', 'failed')).toBe(false)
})
