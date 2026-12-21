/**
 * A connection through the relay tells the account while it is open, and how it ended
 * (`relay-host.ts`, `told`). Refused for its token before a word was sent (the ticket asked with
 * a token the relay no longer takes, as after signing out and in again on a phone), the account
 * is still told so, and asks for a fresh token: the connection that waits for one is made again,
 * never left on "Refreshing connection…" until the app is opened again.
 */
import { expect, test } from 'bun:test'

import { endTold, told } from '../src/host/relay-host.ts'
import type { Transport } from '../src/host/platform/port.ts'

const transport = (): Transport => ({
  start: () => undefined,
  send: () => undefined,
  close: () => undefined,
})

function watched() {
  const releases: (string | undefined)[] = []
  let opened = 0
  const wrapped = told(
    transport(),
    () => {
      opened += 1
      return (how) => void releases.push(how)
    },
    () => undefined,
  )
  return { wrapped, releases, opened: () => opened }
}

test('refused for its token before a word was sent: the account is told, as auth', () => {
  const { wrapped, releases, opened } = watched()
  endTold(wrapped, { kind: 'authentication', detail: 'ticket' })
  expect(opened()).toBe(1)
  expect(releases).toEqual(['auth'])
})

test('any other end before a word was sent tells the account nothing', () => {
  const { wrapped, releases, opened } = watched()
  endTold(wrapped, { kind: 'transient', detail: 'ticket' })
  expect(opened()).toBe(0)
  expect(releases).toEqual([])
})

test('an open connection is let go once, as its end says', () => {
  const { wrapped, releases, opened } = watched()
  wrapped.send('{}')
  endTold(wrapped, { kind: 'authentication', detail: 'closed' })
  endTold(wrapped, { kind: 'authentication', detail: 'closed' })
  expect(opened()).toBe(1)
  expect(releases).toEqual(['auth'])
})
