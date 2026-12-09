/**
 * The home's small readers: how a span, a size, a log line, the daemon's facts, the agents and
 * the chat rules read on their rows. Each word on a row comes from one of these.
 */
import { expect, test } from 'bun:test'

import type { LogLineView, MachineView } from '@localix-code/contracts'

import { rulesSaid } from '../src/home/chat-settings.tsx'
import { clockOf, fieldsText } from '../src/home/daemon-log.tsx'
import { agentsSaid } from '../src/home/daemon-panel.tsx'
import { factsOf, sizeOf, spanOf } from '../src/home/machine-section.tsx'

const machine: MachineView = {
  version: '0.3.0',
  startedAt: '2026-12-08T10:00:00Z',
  protocol: 2,
  pid: 4242,
  folder: '/Users/me/.localixd',
  logFile: null,
  socket: '/Users/me/.localixd/daemon.sock',
  tcp: null,
  store: { format: 7, bytes: 2_621_440 },
  link: null,
  program: { path: '/usr/local/bin/localixd', place: 'own' },
  restartable: true,
}

test('a span reads in its largest whole unit', () => {
  expect([-3, 42, 125, 7300, 200_000].map(spanOf)).toEqual(['0 s', '42 s', '2 min', '2 h', '2 d'])
})

test('a size reads in bytes, kilobytes or megabytes', () => {
  expect([512, 4096, 2_621_440].map(sizeOf)).toEqual(['512 B', '4 KB', '2.5 MB'])
})

test('a log line shows its clock time and its fields after the event', () => {
  const line: LogLineView = {
    at: '2026-12-08T10:01:02.345Z',
    level: 'info',
    event: 'socket.listening',
    fields: { path: '/tmp/s', mode: '600' },
  }
  expect(clockOf(line.at)).toBe('10:01:02')
  expect(clockOf(null)).toBe('')
  expect(fieldsText(line)).toBe('path=/tmp/s mode=600')
})

test('the facts leave out what the daemon did not say', () => {
  const facts = Object.fromEntries(factsOf(machine))
  expect(facts['Remote']).toBe('Not linked')
  expect(facts['Updates']).toBe('By itself')
  expect(facts['Store']).toBe('Format 7, 2.5 MB')
  expect(facts['Listens on']).toBe('/Users/me/.localixd/daemon.sock')
  expect('Process' in facts).toBe(true)
  expect(Object.fromEntries(factsOf({ ...machine, pid: 0 }))['Process']).toBeUndefined()
})

const remote = (state: string, url: string | null) =>
  Object.fromEntries(factsOf({ ...machine, link: { state, url } }))['Remote']

test('the link reads in words, with where to, and an unknown state as it came', () => {
  expect(remote('up', 'https://r.example')).toBe('Linked, https://r.example')
  expect(remote('down', null)).toBe('Linking again')
  expect(remote('off', 'https://r.example')).toBe('Not linked')
  expect(remote('paused', null)).toBe('paused')
})

test('the agents read as two names and how many more', () => {
  expect(agentsSaid([])).toBe('None')
  expect(agentsSaid(['Claude Code'])).toBe('Claude Code')
  expect(agentsSaid(['Claude Code', 'Codex', 'Gemini', 'Qwen'])).toBe('Claude Code, Codex +2')
})

test('the chat rules read as their first line', () => {
  expect(rulesSaid('  \n')).toBe('None')
  expect(rulesSaid('Answer in Russian.\nKeep it short.')).toBe('Answer in Russian.')
})
