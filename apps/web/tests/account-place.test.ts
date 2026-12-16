/**
 * Which account a build signs in to: a build that names none is the release's, and both the
 * browser and the app (the Mac's, the phone's) sign in to the lab's platform, whose page client
 * takes the app's own scheme as a return address and answers the app's own page.
 */
import { expect, test } from 'bun:test'

import { PLATFORM } from '../src/host/account-config.ts'
import { APP_ACCOUNT, WEB_ACCOUNT } from '../src/host/account-place.ts'

test('a build that names no account signs the browser and the app in to the platform', () => {
  expect(WEB_ACCOUNT).toBe(PLATFORM)
  expect(APP_ACCOUNT).toBe(PLATFORM)
})
