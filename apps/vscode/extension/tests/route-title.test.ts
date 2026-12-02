/**
 * The native title of a chat page: the route a message or an intent carries, the session's title
 * (the open session's, else the list's), nothing on the home route, and Rename and Delete hidden
 * when the device denies them.
 */
import { describe, expect, test } from 'bun:test'

import type { SessionId, ViewState } from '@localix-code/contracts'

import { allowedActions, routeIn, routeTitle } from '../src/webview/route-title.ts'

const s1 = 's1' as SessionId
const s2 = 's2' as SessionId

const state = (denied: readonly string[] = []): ViewState =>
  ({
    connection: { denied },
    open: { [s1]: { title: 'Fix login' } },
    sessions: [
      { id: s1, title: 'old name' },
      { id: s2, title: 'Listed only' },
    ],
  }) as unknown as ViewState

describe('route title', () => {
  test('reads the route out of messages and intents', () => {
    expect(routeIn({ type: 'route', route: { kind: 'home' } })).toEqual({ kind: 'home' })
    expect(routeIn({ type: 'focus' })).toBeNull()
  })

  test('the session title, open first, then the list; nothing at home', () => {
    expect(routeTitle({ kind: 'session', session: s1 }, state())).toEqual({
      key: 'session',
      session: s1,
      title: 'Fix login',
    })
    expect(routeTitle({ kind: 'session', session: s2 }, state()).title).toBe('Listed only')
    expect(routeTitle({ kind: 'home' }, state())).toEqual({ key: 'home', session: null, title: '' })
  })

  test('denied actions are hidden', () => {
    expect(allowedActions(state())).toEqual({ rename: true, delete: true })
    expect(allowedActions(state(['sessions.delete']))).toEqual({ rename: true, delete: false })
  })
})
