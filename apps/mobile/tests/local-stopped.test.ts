/**
 * A chat on a server of this phone that the person stopped, or that failed: what the cover over
 * the chat says, and that a server installing, starting or running has none.
 */
import { expect, test } from 'bun:test'

import type { LocalServer } from '../src/local-wire.ts'
import { coverOf } from '../src/local-stopped.tsx'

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
