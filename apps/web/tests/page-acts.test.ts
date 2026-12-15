/**
 * Signing the page out never signs the machine out: in a window whose page signs in itself, Sign
 * In, its Cancel and Sign Out are the page's account's and never reach the machine; every other
 * act does; with no page account (the Mac's window) every act is the machine's.
 */
import { expect, test } from 'bun:test'

import type { Intent } from '@localix-code/contracts'

import { actOf } from '../src/host/page-acts.ts'

function setUp(withPage: boolean) {
  const page: string[] = []
  const machine: string[] = []
  const account = {
    ask: () => void page.push('ask'),
    signOut: () => {
      page.push('signOut')
      return Promise.resolve()
    },
  }
  const act = actOf(withPage ? account : null, (intent) => machine.push(intent.type))
  return { act, page, machine }
}

const SIGNOUT: Intent = { type: 'account.signout' }

test("the page's Sign Out ends the page's session alone, never the machine's sign-in", () => {
  const s = setUp(true)
  s.act(SIGNOUT)
  s.act({ type: 'account.signin', how: 'browser' })
  expect(s.page).toEqual(['signOut', 'ask'])
  expect(s.machine).toEqual([])
  s.act({ type: 'device.deny', rid: 'r1' })
  expect(s.machine).toEqual(['device.deny'])
})

test("a window with no page account (the Mac's) sends every act to its machine", () => {
  const s = setUp(false)
  s.act(SIGNOUT)
  expect(s.machine).toEqual(['account.signout'])
  expect(s.page).toEqual([])
})
