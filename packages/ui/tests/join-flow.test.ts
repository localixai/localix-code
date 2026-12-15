/**
 * Another computer joining, as the window hears it: nothing until it asks with a code or the
 * account's trust log lists it; a device or a request the window already had, this one, or a
 * browser is never taken for it; it is online once the account's machines list it; and a window
 * that cannot list machines ends at the join.
 */
import { NO_ACCOUNT, type LocalixAccountView } from '@localix-code/contracts'
import { expect, test } from 'bun:test'

import { joinSeen, joinSteps } from '../src/machines/join-flow.ts'

const here = { id: 'a'.repeat(32), name: 'This Mac', platform: 'macos', here: true }
const old = { id: 'b'.repeat(32), name: 'Old Box', platform: 'linux', here: false }
const mac = { id: 'c'.repeat(32), name: "Rustam's MacBook Pro", platform: 'macos', here: false }
const chrome = { id: 'd'.repeat(32), name: 'Chrome on Mac', platform: 'browser', here: false }

const account = (more: Partial<LocalixAccountView>): LocalixAccountView => ({
  ...NO_ACCOUNT,
  state: 'signedIn',
  standing: 'member',
  devices: [here, old],
  ...more,
})
const before = new Set([here.id, old.id])
const entry = (id: string) => ({ id, name: 'x', detail: '', way: 'relay' as const })
const states = (steps: readonly { readonly state: string }[]) => steps.map((step) => step.state)

test('nothing heard: every step waits, whatever was already in the account', () => {
  const seen = joinSeen(account({}), before, [entry(old.id)])
  expect(seen).toEqual({ device: null, request: null, online: false })
  expect(states(joinSteps(seen, true))).toEqual(['queued', 'queued', 'queued'])
})

test('it asks with a code: installed, joining, the code said once it shows', () => {
  const asks = { rid: 'r1', name: mac.name, platform: 'macos', ready: false }
  const waiting = joinSteps(joinSeen(account({ requests: [asks] }), before, []), true)
  expect(states(waiting)).toEqual(['passed', 'running', 'queued'])
  expect(waiting[1]?.detail).toBe(`Waiting for ${mac.name} to show its code…`)
  const ready = joinSteps(
    joinSeen(account({ requests: [{ ...asks, ready: true }] }), before, []),
    true,
  )
  expect(ready[1]?.detail).toBe(`Type the code ${mac.name} shows.`)
})

test('a browser asking or joining is not the computer', () => {
  const asks = { rid: 'r2', name: chrome.name, platform: 'browser', ready: true }
  const seen = joinSeen(account({ devices: [here, old, chrome], requests: [asks] }), before, [])
  expect(seen).toEqual({ device: null, request: null, online: false })
})

test('it joined: in the account, then online once the machines list it', () => {
  const joined = account({ devices: [here, old, mac] })
  const seen = joinSeen(joined, before, [entry(old.id)])
  expect(seen.device?.name).toBe(mac.name)
  expect(states(joinSteps(seen, true))).toEqual(['passed', 'passed', 'running'])
  const online = joinSeen(joined, before, [entry(old.id), entry(mac.id)])
  expect(states(joinSteps(online, true))).toEqual(['passed', 'passed', 'passed'])
})

test('a window that lists no machines ends at the join', () => {
  const seen = joinSeen(account({ devices: [here, old, mac] }), before, [])
  expect(states(joinSteps(seen, false))).toEqual(['passed', 'passed'])
})
