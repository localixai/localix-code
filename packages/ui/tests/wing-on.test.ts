/**
 * The person's switch for the small window, which is this device's preference: on for whoever never chose, and off for whoever had
 * turned it off before that was so. The shell is told it at the start and at each change. A shell with no such window has none of it.
 */
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'

import { followOtherWindows, preferences, setPreference } from '../src/lib/preferences.ts'
import { openWing, setWing, switchWing, wingOn } from '../src/wing/wing-on.ts'
import { openPage } from './support/page.ts'
import { fakeWing } from './support/wing.ts'

const page = openPage()
Object.assign(globalThis, { localStorage: page.localStorage })
afterAll(() => page.close())

let gone = () => {}
beforeEach(() => setPreference('smallWindow', false))
afterEach(() => {
  gone()
  gone = () => {}
})

const turns = async () => {
  for (let at = 0; at < 4; at += 1) await Promise.resolve()
}

async function begun(there?: Parameters<typeof fakeWing>[0]) {
  const shell = fakeWing(there)
  gone = setWing(shell.port)
  await turns()
  return shell
}

test('the shell is told the switch at the start and at each change, once', async () => {
  const shell = await begun()
  expect(wingOn()).toBe(false)
  switchWing(true)
  switchWing(true)
  expect(wingOn()).toBe(true)
  setPreference('agentChrome', true)
  setPreference('agentChrome', false)
  switchWing(false)
  expect(shell.of('on')).toEqual([[false], [true], [false]])
})

test('opened, it is turned on by that, before it opens', async () => {
  const shell = await begun()
  openWing()
  expect(preferences().smallWindow).toBe(true)
  // There is no chat on this page for it to come out of.
  expect(shell.called.map(([name]) => name)).toEqual(['on', 'full', 'on', 'open'])
})

test('whether its keys work over full screen is told as it is chosen', async () => {
  const shell = await begun()
  setPreference('smallFull', false)
  setPreference('smallFull', true)
  expect(shell.of('full')).toEqual([[true], [false], [true]])
})

test('a shell with no small window has none, however the switch stands', async () => {
  setPreference('smallWindow', true)
  const shell = await begun(null)
  expect(wingOn()).toBe(false)
  expect(shell.called).toEqual([])
})

/** What an earlier release had kept, read as this one starts. */
function had(kept: object | null): void {
  followOtherWindows(window)
  if (kept === null) localStorage.removeItem('lx-preferences')
  else localStorage.setItem('lx-preferences', JSON.stringify(kept))
  const told = Object.assign(new page.Event('storage'), { key: 'lx-preferences' })
  window.dispatchEvent(told as unknown as Event)
}

test.each([
  ['never chose', null, false, true],
  ['never chose, and has changed another setting', { wing: false, theme: 'dark' }, false, true],
  ['had turned it off', { wing: false }, true, false],
  ['had it on', { wing: true }, true, true],
  ['has turned it off since', { wing: true, smallWindow: false }, true, false],
] as const)('who %s has it so, and it is asked no more', async (_, kept, before, on) => {
  had(kept)
  const shell = await begun({ before })
  expect([wingOn(), shell.of('on')]).toEqual([on, [[on]]])
  // By the next start it had been here in any case.
  gone()
  const next = await begun({ before: true })
  expect(next.of('on')).toEqual([[on]])
})

test('its button in the corner and its keys stay as they were chosen', () => {
  had({ wingCorner: false, wingFull: false })
  expect(preferences()).toMatchObject({ smallCorner: false, smallFull: false })
  had(null)
  expect(preferences()).toMatchObject({ smallCorner: true, smallFull: true, smallWindow: null })
})
