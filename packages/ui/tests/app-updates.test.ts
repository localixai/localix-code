/**
 * The app's updates in Settings' words: the last look while current, each state of the app's
 * update, the one action each state offers, and a build with no release key offering nothing.
 */
import { expect, test } from 'bun:test'

import type { AppUpdate, AppUpdateState } from '../src/home/app-updates.ts'
import { ago, updateAction, updateSaid } from '../src/home/app-updates.ts'

const NOW = 1_800_000_000_000
const state = (app: AppUpdate, more: Partial<AppUpdateState> = {}): AppUpdateState => ({
  version: '0.1.0',
  app,
  checking: false,
  checked: null,
  error: null,
  signed: true,
  finish: 'installer',
  ...more,
})

test('the last look, in words a person acts on', () => {
  expect(updateSaid(state({ state: 'current' }), NOW)).toBe('Up to date')
  expect(updateSaid(state({ state: 'current' }, { checked: NOW - 12 * 60_000 }), NOW)).toBe(
    'Up to date · checked 12 min ago',
  )
  expect(updateSaid(state({ state: 'current' }, { checking: true }), NOW)).toBe(
    'Checking for updates…',
  )
  expect(updateSaid(state({ state: 'current' }, { error: 'io: refused' }), NOW)).toBe(
    'Couldn’t check for updates. Check again later.',
  )
  expect(ago(NOW - 3 * 3_600_000, NOW)).toBe('3 h ago')
  expect(ago(NOW - 3 * 86_400_000, NOW)).toBe('3 days ago')
})

test('each state of the app’s update says itself and offers its one action', () => {
  const cases: readonly [AppUpdate, string, string | null][] = [
    [{ state: 'current' }, 'Up to date', 'Check'],
    [
      { state: 'available', to: '0.2.0', size: 41e6, urgent: true },
      'Important fix · 0.2.0 is out · 41 MB',
      'Update',
    ],
    [{ state: 'downloading', to: '0.2.0', done: 0.42 }, 'Downloading 0.2.0 · 42%', null],
    [{ state: 'ready', to: '0.2.0' }, '0.2.0 is downloaded', 'Install'],
    [{ state: 'asked', to: '0.2.0' }, 'Android asks you to install 0.2.0', 'Install'],
    [
      { state: 'failed', to: '0.2.0', why: 'the digest did not match' },
      'Couldn’t update to 0.2.0: the digest did not match',
      'Retry',
    ],
    [
      { state: 'failed', to: null, why: 'x' },
      'Couldn’t check for updates. Check again later.',
      'Check',
    ],
  ]
  for (const [app, said, action] of cases) {
    expect(updateSaid(state(app), NOW)).toBe(said)
    expect(updateAction(state(app))).toBe(action as ReturnType<typeof updateAction>)
  }
  expect(updateAction(state({ state: 'current' }, { checking: true }))).toBeNull()
})

test('on a computer an update is made ready at once and a restart finishes it', () => {
  const restart = { finish: 'restart' } as const
  const ready = state({ state: 'ready', to: '0.2.0' }, restart)
  expect(updateSaid(ready, NOW)).toBe('0.2.0 is ready · restart to install it')
  expect(updateAction(ready)).toBe('Restart')
  const available = state({ state: 'available', to: '0.2.0', size: 41e6, urgent: false }, restart)
  expect(updateAction(available)).toBe('Update')
})

test('a build with no release key takes no updates and offers nothing', () => {
  const unsigned = state({ state: 'current' }, { signed: false })
  expect(updateSaid(unsigned, NOW)).toBe('This build takes no updates')
  expect(updateAction(unsigned)).toBeNull()
})

test('an app its store updates says so and offers nothing', () => {
  const store = { finish: 'store' } as const
  for (const more of [store, { ...store, error: 'io: refused' }, { ...store, checking: true }]) {
    expect(updateSaid(state({ state: 'current' }, more), NOW)).toBe(
      'Google Play keeps the app up to date',
    )
    expect(updateAction(state({ state: 'current' }, more))).toBeNull()
  }
})
