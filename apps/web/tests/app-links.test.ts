/**
 * The app's own addresses that open a place in its window (TERM-150): the link a browser's page on
 * this computer offers as Open Localix Code opens Settings › This Computer, from the address the
 * app was opened by or one that brings it to the front; a sign-in coming back by the same scheme,
 * another scheme or a malformed address opens nothing.
 */
import { expect, test } from 'bun:test'

import type { SettingsRoute } from '@localix-code/contracts'
import { APP_REMOTE_LINK } from '@localix-code/contracts'

import { followAppLinks, placeOfLink } from '../src/host/app-links.ts'

const THIS_COMPUTER: SettingsRoute = { section: 'computers', machine: null, here: true }

test('the remote access link names Settings › This Computer', () => {
  expect(placeOfLink(APP_REMOTE_LINK)).toEqual(THIS_COMPUTER)
  expect(placeOfLink('ai.localix.code://settings/remote')).toEqual(THIS_COMPUTER)
})

test('a sign-in coming back, another scheme or no address names no place', () => {
  for (const url of [
    'ai.localix.code://sign-in?code=1&state=2',
    'https://code.localix.ai/settings/remote',
    'ai.localix.code://settings/other',
    'not an address',
    '',
  ])
    expect(placeOfLink(url)).toBeNull()
})

test('each address the app is opened by that names a place opens it, the rest nothing', () => {
  const opened: SettingsRoute[] = []
  const listeners: ((url: string) => void)[] = []
  const heard = (url: string) => listeners.forEach((listener) => listener(url))
  followAppLinks(
    (listener) => listeners.push(listener),
    (place) => opened.push(place),
  )
  heard('ai.localix.code://sign-in?code=1')
  expect(opened).toEqual([])
  heard(APP_REMOTE_LINK)
  heard(APP_REMOTE_LINK)
  expect(opened).toEqual([THIS_COMPUTER, THIS_COMPUTER])
})
