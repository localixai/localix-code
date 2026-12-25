/** What Copy Details puts on the clipboard: versions and states, never who or where. */
import { expect, test } from 'bun:test'

import { EMPTY_STATE } from '@localix-code/view'

import { appDetails } from '../src/home/app-details.ts'
import { endedByRestart } from '../src/home/restart-ask.tsx'

test('no name, path, address or id is among the details', () => {
  const state = {
    ...EMPTY_STATE,
    connection: {
      ...EMPTY_STATE.connection,
      phase: 'stopped' as const,
      daemon: { version: '0.20.0', protocol: 7 },
      device: 'web-secret-id',
      problem: { title: 'ws://secret.host', detail: '/Users/secret', actions: [], passing: true },
    },
    system: {
      name: 'secret Mac',
      hostname: 'secret.local',
      os: 'darwin',
      osName: 'macOS 26',
      arch: 'arm64',
      cpus: 8,
      memory: 1,
      home: '/Users/secret',
    },
  }
  const text = appDetails('1.2.3', 'Test Browser', state)
  expect(text).not.toContain('secret')
  expect(text.split('\n')).toEqual([
    'Localix Code 1.2.3',
    'Device: Test Browser',
    'localixd: 0.20.0 (protocol 7)',
    'Computer: macOS 26 arm64',
    'Connection: stopped, connecting again',
  ])
})

const row = (turn: string) => ({ turn }) as never
const terminal = (end: unknown) => ({ end }) as never

const said = (turns: string[], ends: unknown[]) =>
  endedByRestart({ sessions: turns.map(row), terminals: { list: ends.map(terminal) } })

test('a restart says what it ends, and nothing when nothing runs', () => {
  expect(said(['idle'], [{ code: 0 }])).toBeNull()
  expect(said(['running', 'waiting', 'idle'], [null])).toBe('2 chats and 1 terminal')
  expect(said([], [null, null])).toBe('2 terminals')
})
