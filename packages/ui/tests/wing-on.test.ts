/**
 * The person's switch for Localix Wing, which is this device's preference: the shell is told it at the start and
 * at each change, and only opening it turns it on by itself. A shell with no Wing has none of it.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'

import { preferences, setPreference } from '../src/lib/preferences.ts'
import { openWing, setWing, switchWing, wingOn } from '../src/wing/wing-on.ts'
import { openPage } from './support/page.ts'
import { fakeWing } from './support/wing.ts'

const page = openPage()
afterAll(() => page.close())

let gone = () => {}
afterEach(() => {
  gone()
  gone = () => {}
  setPreference('wing', false)
})

const turns = async () => {
  for (let at = 0; at < 4; at += 1) await Promise.resolve()
}

async function begun(there: Parameters<typeof fakeWing>[0] = {}) {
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
  expect(preferences().wing).toBe(true)
  // There is no chat on this page for it to come out of.
  expect(shell.called.map(([name]) => name)).toEqual(['on', 'full', 'on', 'open'])
})

test('a leave taken back by the system leaves the switch as the person has it', async () => {
  setPreference('wing', true)
  const shell = await begun()
  shell.lets({ reads: false })
  expect(wingOn()).toBe(true)
  expect(shell.of('on')).toEqual([[true]])
})

test('whether its keys work over full screen is told as it is chosen', async () => {
  const shell = await begun()
  setPreference('wingFull', false)
  setPreference('wingFull', true)
  expect(shell.of('full')).toEqual([[true], [false], [true]])
})

test('a shell with no Wing has none, however the switch stands', async () => {
  setPreference('wing', true)
  const shell = await begun(null)
  expect(wingOn()).toBe(false)
  expect(shell.called).toEqual([])
})
