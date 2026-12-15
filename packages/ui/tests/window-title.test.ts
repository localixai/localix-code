/**
 * The browser tab's title: the product first, then the project and the chat shown, or the next
 * work session's number while no chat is shown; with no project, the machine's name.
 */
import { expect, test } from 'bun:test'

import type { SessionRow } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'

import { keyLabel } from '../src/workspace/keys.ts'
import { chatName, windowTitle } from '../src/workspace/window-title.ts'

const known = <T>(value: T | null): T => {
  if (value === null) throw new Error('an empty id')
  return value
}

const chat = (id: string, title: string, cwd: string): SessionRow => ({
  id: known(sessionId(id)),
  title,
  cwd,
  harness: { id: known(harnessId('fake')), name: 'Fake' },
  turn: 'idle',
  updatedAt: 0,
  origin: 'made',
})

const sessions = [
  chat('a', 'Fix the login', '/work/alpha'),
  chat('b', '  ', '/work/alpha'),
  chat('c', 'Other', '/work/beta'),
]

test('the product leads, then the project and the chat shown', () => {
  expect(windowTitle({ sessions, chosen: 'a' }, '/work/alpha', 'Mac')).toBe(
    'Localix Code — alpha · Fix the login',
  )
  expect(windowTitle({ sessions, chosen: 'b' }, '/work/alpha', 'Mac')).toBe(
    'Localix Code — alpha · Untitled chat',
  )
})

test('with no chat shown, the next work session of this project', () => {
  expect(windowTitle({ sessions, chosen: null }, '/work/alpha/', 'Mac')).toBe(
    'Localix Code — alpha · Work Session 3',
  )
})

test('the chat shown has one name, the crumb’s, its tab’s and the title’s', () => {
  expect(chatName({ sessions, chosen: 'a' }, '/work/alpha')).toBe('Fix the login')
  expect(chatName({ sessions, chosen: null }, '/work/alpha')).toBe('Work Session 3')
  expect(chatName({ sessions, chosen: null }, '/work/beta')).toBe('Work Session 2')
})

test('with no project, the machine', () => {
  expect(windowTitle({ sessions, chosen: 'a' }, null, 'Studio')).toBe('Localix Code — Studio')
})

test('a chord reads as macOS writes it on a Mac, in words elsewhere', () => {
  expect(keyLabel('cmd+alt+n', true)).toBe('⌥⌘N')
  expect(keyLabel('cmd+shift+k', true)).toBe('⇧⌘K')
  expect(keyLabel('ctrl+cmd+p', true)).toBe('⌃⌘P')
  expect(keyLabel('cmd+alt+n', false)).toBe('Ctrl+Alt+N')
  expect(keyLabel('ctrl+cmd+p', false)).toBe('Ctrl+Alt+P')
})
