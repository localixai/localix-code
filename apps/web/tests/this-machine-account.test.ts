/**
 * This Mac's localixd and the account the app signed in to: signed out, its sign-in is begun once
 * in the person's browser, in the run the person signed the app in and in no later one; signed in
 * to the same account, nothing; to another, the window is told whose, and nothing is switched;
 * before the daemon says anything, nothing happens.
 */
import { expect, test } from 'bun:test'

import type { LocalixAccountView } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'

import type { Intent } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'

import { daemonStep, followDaemonAccount } from '../src/host/this-machine-account.ts'

const as = (
  state: LocalixAccountView['state'],
  email: string | null = null,
): LocalixAccountView => ({
  ...NO_ACCOUNT,
  state,
  email,
})

test('before the daemon says anything, or the app knows its own account, nothing happens', () => {
  expect(daemonStep(NO_ACCOUNT, 'ana@example.com')).toEqual({ kind: 'wait' })
  expect(daemonStep(null, 'ana@example.com')).toEqual({ kind: 'wait' })
  expect(daemonStep(as('signedOut'), null)).toEqual({ kind: 'wait' })
  expect(daemonStep(as('signingIn'), 'ana@example.com')).toEqual({ kind: 'wait' })
})

test('signed out or asked to sign in again: its sign-in is begun', () => {
  expect(daemonStep(as('signedOut'), 'ana@example.com')).toEqual({ kind: 'sign-in' })
  expect(daemonStep(as('needsLogin', 'ana@example.com'), 'ana@example.com')).toEqual({
    kind: 'sign-in',
  })
})

test('the same account is nothing to do; another is said, never switched', () => {
  expect(daemonStep(as('signedIn', 'Ana@Example.com'), 'ana@example.com')).toEqual({
    kind: 'same',
  })
  expect(daemonStep(as('signedIn', 'work@example.com'), 'ana@example.com')).toEqual({
    kind: 'other',
    daemon: 'work@example.com',
  })
})

/** A store of the daemon's account alone, as the follower reads it, and a way to change it. */
function daemonStore(first: LocalixAccountView) {
  let account = first
  const heard = new Set<() => void>()
  const store = {
    snapshot: () => ({ view: { connection: { phase: 'ready' }, account } }),
    subscribe: (listener: () => void) => {
      heard.add(listener)
      return () => heard.delete(listener)
    },
  } as unknown as PageStore
  const set = (next: LocalixAccountView) => {
    account = next
    for (const listener of heard) listener()
  }
  return { store, set }
}

const PAGE = 'ana@example.com'
const ATTEMPT = { id: 'a1', url: 'https://id.localix.ai/authorize?state=s1', userCode: null }

test('the sign-in it begins opens its page in the browser, once: localixd opens none', () => {
  const daemon = daemonStore({ ...NO_ACCOUNT, state: 'signedOut' })
  const acts: Intent[] = []
  const pages: string[] = []
  followDaemonAccount({
    store: daemon.store,
    page: () => PAGE,
    asked: () => true,
    act: (intent) => acts.push(intent),
    other: () => undefined,
    open: (url) => pages.push(url),
  })
  expect(acts).toEqual([{ type: 'account.signin', how: 'browser' }])
  daemon.set({ ...NO_ACCOUNT, state: 'signingIn', attempt: ATTEMPT })
  daemon.set({ ...NO_ACCOUNT, state: 'signingIn', attempt: { ...ATTEMPT } })
  expect(pages).toEqual([ATTEMPT.url])
})

test('a sign-in it did not begin opens nothing; Switch begins one and opens its page', () => {
  const daemon = daemonStore({ ...NO_ACCOUNT, state: 'signedIn', email: 'bo@example.com' })
  const acts: Intent[] = []
  const pages: string[] = []
  const follower = followDaemonAccount({
    store: daemon.store,
    page: () => PAGE,
    asked: () => false,
    act: (intent) => acts.push(intent),
    other: () => undefined,
    open: (url) => pages.push(url),
  })
  daemon.set({ ...NO_ACCOUNT, state: 'signingIn', attempt: ATTEMPT })
  expect(pages).toEqual([])
  follower.switch()
  expect(acts).toEqual([{ type: 'account.signout' }, { type: 'account.signin', how: 'browser' }])
  daemon.set({
    ...NO_ACCOUNT,
    state: 'signingIn',
    attempt: { ...ATTEMPT, id: 'a2', url: 'https://x/2' },
  })
  expect(pages).toEqual(['https://x/2'])
})

test('an app opened already signed in begins nothing and opens no page: the browser is the person\u2019s', () => {
  const daemon = daemonStore({ ...NO_ACCOUNT, state: 'signedOut' })
  const acts: Intent[] = []
  const pages: string[] = []
  let asked = false
  followDaemonAccount({
    store: daemon.store,
    page: () => PAGE,
    asked: () => asked,
    act: (intent) => acts.push(intent),
    other: () => undefined,
    open: (url) => pages.push(url),
  })
  // A sign-in another client of the machine began opens nothing here either.
  daemon.set({ ...NO_ACCOUNT, state: 'signingIn', attempt: ATTEMPT })
  daemon.set({ ...NO_ACCOUNT, state: 'needsLogin' })
  expect(acts).toEqual([])
  expect(pages).toEqual([])
  // The person signs the app in again in this run: the machine follows, once.
  asked = true
  daemon.set({ ...NO_ACCOUNT, state: 'signedOut' })
  daemon.set({ ...NO_ACCOUNT, state: 'signedOut' })
  expect(acts).toEqual([{ type: 'account.signin', how: 'browser' }])
})
