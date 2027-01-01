/**
 * The app's own addresses that open a place in its window: the link a browser's page on this
 * computer offers as Open Localix Code opens Settings › This Computer (TERM-150), the ones of the
 * app's icon a new session or a chat by the window's own address; a sign-in coming back by the
 * same scheme, another scheme or a malformed address opens nothing.
 */
import { expect, test } from 'bun:test'

import type { WindowRoute } from '@localix-code/contracts'
import { APP_REMOTE_LINK, NO_PLACE, sessionId } from '@localix-code/contracts'

import { appLinkOf, followAppLinks, openAppLink } from '../src/host/app-links.ts'

/** What `url` opens, as the kind of place and where. */
function opened(url: string): unknown[] {
  const heard: unknown[] = []
  openAppLink(url, {
    settings: (at) => heard.push(['settings', at]),
    newSession: () => heard.push(['new']),
    window: (at) => heard.push(['window', at]),
  })
  return heard
}

const THIS_COMPUTER = ['settings', { section: 'computers', machine: null, here: true }]

test('the remote access link opens Settings › This Computer', () => {
  expect(opened(APP_REMOTE_LINK)).toEqual([THIS_COMPUTER])
  expect(opened('ai.localix.code://settings/remote')).toEqual([THIS_COMPUTER])
})

test('the languages that can be spoken are opened by an address', () => {
  expect(opened('ai.localix.code://settings/voice')).toEqual([
    ['settings', { section: 'voice', machine: null, here: false }],
  ])
})

test("the icon's links open a new session and a chat where it is", () => {
  expect(opened('ai.localix.code://new')).toEqual([['new']])
  const chat: WindowRoute = {
    ...NO_PLACE,
    machine: 'phone:one',
    project: 'p1',
    chat: sessionId('s-1'),
  }
  expect(opened(appLinkOf(chat))).toEqual([['window', chat]])
})

test('a sign-in coming back, another scheme or no address opens nothing', () => {
  for (const url of [
    'ai.localix.code://sign-in?code=1&state=2',
    'https://code.localix.ai/settings/remote',
    'ai.localix.code://settings/other',
    'ai.localix.code://window',
    'ai.localix.code://window#/machines/../../etc',
    'not an address',
    '',
  ])
    expect(opened(url)).toEqual([])
})

test('each address the app is opened by is heard, and one the window cannot open is let go', () => {
  let told = 0
  const listeners: ((url: string) => void)[] = []
  followAppLinks((listener) => listeners.push(listener), { settings: () => (told += 1) })
  for (const url of ['ai.localix.code://new', APP_REMOTE_LINK, APP_REMOTE_LINK])
    for (const listener of listeners) listener(url)
  expect(told).toBe(2)
})
