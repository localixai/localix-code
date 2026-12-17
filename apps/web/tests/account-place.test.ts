/**
 * Which account a build signs in to: a build that names none is the release's, and both the
 * browser and the app (the Mac's, the phone's) sign in to the lab's platform, whose page client
 * takes the app's own scheme as a return address and answers the app's own page. Each account
 * names the page a person opens its computers at from another device (Open on Your Phone…): where
 * its session service answers, the stand's under `/code`.
 */
import { expect, test } from 'bun:test'

import { LOCAL_STACK, PLATFORM, serviceBase } from '../src/host/account-config.ts'
import { APP_ACCOUNT, OPENS_AT, WEB_ACCOUNT } from '../src/host/account-place.ts'

test('a build that names no account signs the browser and the app in to the platform', () => {
  expect(WEB_ACCOUNT).toBe(PLATFORM)
  expect(APP_ACCOUNT).toBe(PLATFORM)
  expect(OPENS_AT).toBe(PLATFORM.page)
})

test('each account names the page its computers are opened at, where its service answers', () => {
  expect(PLATFORM.page).toBe('https://code.localix.ai')
  expect(LOCAL_STACK.page).toBe('http://localhost:8787/code')
  expect(serviceBase(PLATFORM.page)).toBe('/auth')
  expect(serviceBase(LOCAL_STACK.page)).toBe('/code/auth')
})
