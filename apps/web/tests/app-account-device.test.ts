/**
 * What the Mac app's own page is in the account's log: a page, by the word the log tells pages
 * from machines with. A Mac's localixd is `macos`; were the app's page `macos` too, the account's
 * machines would list "Localix Code on a Mac" as a machine nobody can reach.
 */
import { expect, test } from 'bun:test'

import { MAC_PAGE } from '../src/host/app-account.ts'

test('the Mac app’s page joins its account as a page, never as a Mac', () => {
  expect(MAC_PAGE.name).toBe('Localix Code on a Mac')
  expect(MAC_PAGE.platform).toBe('browser')
})
