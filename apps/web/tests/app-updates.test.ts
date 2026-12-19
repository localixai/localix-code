/** The app's updates as the page holds them: read at start, then kept by their events. */
import { expect, test } from 'bun:test'

import { UPDATE_EVENT } from '../src/host/app-update-wire.ts'
import type { UpdatesShell } from '../src/host/app-updates.ts'
import { shellUpdates } from '../src/host/app-updates.ts'

const current = {
  version: '0.4.0',
  app: { state: 'current' },
  auto: true,
  checking: false,
  checked: 1_765_000_000,
  error: null,
  signed: true,
}

function fakeShell(answers: Record<string, unknown>) {
  const heard = new Map<string, (payload: unknown) => void>()
  const calls: Array<{ command: string; args: unknown }> = []
  let unlistened = 0
  const shell: UpdatesShell = {
    invoke: async (command, args) => {
      calls.push({ command, args })
      return answers[command]
    },
    listen: async (event, hear) => {
      heard.set(event, hear)
      return () => {
        unlistened += 1
        if (heard.get(event) === hear) heard.delete(event)
      }
    },
  }
  return {
    shell,
    calls,
    unlistened: () => unlistened,
    say: (event: string, payload: unknown) => heard.get(event)?.(payload),
  }
}

test('the state loads with the app and follows its events', async () => {
  const fake = fakeShell({ update_state: current })
  const updates = shellUpdates(fake.shell)
  let told = 0
  updates.subscribe(() => told++)
  await updates.load()
  expect(updates.snapshot()?.version).toBe('0.4.0')
  expect(updates.snapshot()?.checked).toBe(1_765_000_000_000)
  fake.say(UPDATE_EVENT, {
    ...current,
    app: { state: 'available', to: '0.5.0', size: 9, urgent: true },
  })
  expect(updates.snapshot()?.app).toEqual({
    state: 'available',
    to: '0.5.0',
    size: 9,
    urgent: true,
  })
  expect(told).toBe(2)
})

test('a state that does not read leaves the last one', async () => {
  const fake = fakeShell({ update_state: current })
  const updates = shellUpdates(fake.shell)
  await updates.load()
  fake.say(UPDATE_EVENT, { version: 3 })
  expect(updates.snapshot()?.version).toBe('0.4.0')
})

test('each action asks the shell and takes its answer', async () => {
  const fake = fakeShell({
    update_state: current,
    update_check: { ...current, checking: true },
    update_set_auto: { ...current, auto: false },
  })
  const updates = shellUpdates(fake.shell)
  await updates.load()
  await updates.check()
  expect(updates.snapshot()?.checking).toBe(true)
  await updates.setAuto(false)
  expect(updates.snapshot()?.auto).toBe(false)
  expect(fake.calls.map((call) => call.command)).toEqual([
    'update_state',
    'update_check',
    'update_set_auto',
  ])
  expect(fake.calls.at(-1)?.args).toEqual({ on: false })
})

test('dispose unlistens update events and ignores subsequent notifications', async () => {
  const fake = fakeShell({ update_state: current })
  const updates = shellUpdates(fake.shell)
  let told = 0
  updates.subscribe(() => told++)
  await updates.load()
  expect(told).toBe(1)
  updates.dispose()
  expect(fake.unlistened()).toBe(1)
  fake.say(UPDATE_EVENT, { ...current, version: '0.9.0' })
  expect(told).toBe(1)
  expect(updates.snapshot()?.version).toBe('0.4.0')
})
