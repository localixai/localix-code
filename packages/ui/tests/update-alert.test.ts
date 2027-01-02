/** The app's own update over the composer: what waits for the person, with the press that finishes it; nothing of what goes on by itself. */
import { expect, test } from 'bun:test'

import { updateAlert } from '../src/dock/update-alert.ts'
import type { AppUpdate, AppUpdateState } from '../src/home/app-updates.ts'

const at = (app: AppUpdate, more: Partial<AppUpdateState> = {}): AppUpdateState => ({
  version: '0.22.0',
  app,
  checking: false,
  checked: 1,
  error: null,
  signed: true,
  finish: 'restart',
  ...more,
})
const nothing = () => undefined
const says = (state: AppUpdateState | null, hidden: ReadonlySet<string> = new Set()) =>
  updateAlert(state, nothing, nothing, hidden)

test('one that is ready says so, with Update', () => {
  const pressed: string[] = []
  const state = at({ state: 'ready', to: '0.23.0' })
  const alert = updateAlert(state, () => pressed.push('update'), nothing, new Set())
  expect(alert?.text).toBe('Localix Code 0.23.0 is ready')
  if (alert?.action && 'run' in alert.action) alert.action.run()
  expect([alert?.action?.label, pressed]).toEqual(['Update', ['update']])
})

test('put off, it is not said again, and a newer one is', () => {
  const hidden = new Set<string>()
  const ready = at({ state: 'ready', to: '0.23.0' })
  updateAlert(ready, nothing, (key) => hidden.add(key), hidden)?.hide?.()
  expect(says(ready, hidden)).toBeNull()
  expect(says(at({ state: 'ready', to: '0.24.0' }), hidden)).not.toBeNull()
})

test('one that mends what is not safe cannot be put off', () => {
  const urgent = at({ state: 'available', to: '0.23.0', size: 9, urgent: true })
  expect(says(urgent)?.hide).toBeNull()
})

test('one that did not go is tried again; a look that failed is Settings’', () => {
  const failed = says(at({ state: 'failed', to: '0.23.0', why: 'no room' }))
  expect([failed?.tone, failed?.aside, failed?.action?.label]).toEqual([
    'warning',
    'no room',
    'Try Again',
  ])
  expect(says(at({ state: 'failed', to: null, why: 'offline' }))).toBeNull()
})

test('nothing of what goes on by itself, of a store’s app, or of a build with no updates', () => {
  const ready: AppUpdate = { state: 'ready', to: '0.23.0' }
  for (const state of [
    null,
    at({ state: 'current' }),
    at({ state: 'downloading', to: '0.23.0', done: 0.4 }),
    at(ready, { finish: 'store' }),
    at(ready, { signed: false }),
  ])
    expect(says(state)).toBeNull()
})
