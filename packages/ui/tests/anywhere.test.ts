/**
 * The keys that work in any app: only a host that takes them from the system lists them, it is
 * told each one's chord by its id and again only as that one changes, and a chord the system
 * refuses is said to the person who chose it, never at the start. The
 * small window's is there only while the person has it on.
 */
import { afterEach, expect, test } from 'bun:test'

import { setPreference } from '../src/lib/preferences.ts'
import { dismissToast, toastNow } from '../src/toast/store.ts'
import { hostKeys, takeAnywhereKeys } from '../src/workspace/anywhere.ts'
import { keyLabel, onMac } from '../src/workspace/keys.ts'
import { bindKey, resetKeys } from '../src/workspace/shortcuts.ts'
import { setSmallWindow } from '../src/small-window/switch.ts'
import { fakeSmallWindow } from './support/small-window.ts'

const listed = () => hostKeys().flatMap((key) => ('anywhere' in key ? [key.id] : []))
const turns = async () => {
  for (let at = 0; at < 4; at += 1) await Promise.resolve()
}

let stop = () => {}
let gone = () => {}
afterEach(() => {
  stop()
  gone()
  stop = gone = () => {}
  setPreference('smallWindow', false)
  resetKeys()
  dismissToast(toastNow()?.id ?? -1)
})

test('a browser lists no key of any app; a host that takes them does', () => {
  expect(listed()).toEqual([])
  stop = takeAnywhereKeys(() => Promise.resolve())
  expect(listed()).toEqual(['new-anywhere'])
  stop()
  expect(listed()).toEqual([])
})

test('the host is told each chord by its id, and again only as that one changes', () => {
  const told: (readonly [string, string | null])[] = []
  stop = takeAnywhereKeys((id, keys) => Promise.resolve(told.push([id, keys])))
  bindKey('search', 'cmd+shift+p')
  bindKey('new-anywhere', 'alt+cmd+l')
  bindKey('new-anywhere', null)
  expect(told).toEqual([
    ['new-anywhere', 'ctrl+alt+cmd+n'],
    ['new-anywhere', 'alt+cmd+l'],
    ['new-anywhere', null],
  ])
})

test('keys another app had are asked for again as they are chosen again', async () => {
  const told: (string | null)[] = []
  let isTaken = true
  stop = takeAnywhereKeys((_, keys) => {
    told.push(keys)
    return isTaken ? Promise.reject(new Error('taken')) : Promise.resolve()
  })
  bindKey('new-anywhere', 'alt+cmd+l')
  await turns()
  isTaken = false
  bindKey('new-anywhere', 'alt+cmd+l')
  await turns()
  bindKey('search', 'cmd+shift+p')
  expect(told.slice(1)).toEqual(['alt+cmd+l', 'alt+cmd+l'])
})

test('the keys of the small window are told while it is on, and given back as it goes off', async () => {
  const told: (readonly [string, string | null])[] = []
  stop = takeAnywhereKeys((id, keys) => Promise.resolve(told.push([id, keys])))
  told.length = 0
  gone = setSmallWindow(fakeSmallWindow().port)
  await turns()
  expect(told).toEqual([])
  expect(listed()).toEqual(['new-anywhere'])
  setPreference('smallWindow', true)
  expect(told).toEqual([
    ['open-small', 'alt+space'],
    ['open-code', 'alt+shift+space'],
  ])
  expect(listed()).toEqual(['new-anywhere', 'open-small', 'open-code'])
  setPreference('smallWindow', false)
  expect(told.slice(2)).toEqual([
    ['open-small', null],
    ['open-code', null],
  ])
  expect(listed()).toEqual(['new-anywhere'])
})

test('with no small window beside the app its key is none, whatever was chosen', async () => {
  setPreference('smallWindow', true)
  const told: string[] = []
  stop = takeAnywhereKeys((id) => Promise.resolve(told.push(id)))
  gone = setSmallWindow(fakeSmallWindow(null).port)
  await turns()
  expect(told).toEqual(['new-anywhere'])
})

test('a chord another app holds is said once chosen, and not as the app starts', async () => {
  setPreference('smallWindow', true)
  stop = takeAnywhereKeys(() => Promise.reject(new Error('taken')))
  gone = setSmallWindow(fakeSmallWindow().port)
  await turns()
  expect(toastNow()).toBeNull()
  bindKey('new-anywhere', 'alt+cmd+l')
  await turns()
  expect(toastNow()?.text).toBe(`${keyLabel('alt+cmd+l', onMac())} is taken`)
})
