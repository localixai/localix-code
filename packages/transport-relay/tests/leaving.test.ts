/**
 * A long message's progress: what waits on a channel is the message at first, and falls only as
 * the machine grants room for more of it, so it says what the machine has taken.
 */
import { expect, test } from 'bun:test'

import { writeFrame } from '../src/channels/frame.ts'
import { Session } from '../src/channels/session.ts'

const drain = (session: Session) => {
  while (session.nextRecord() !== null);
}

test('what waits falls as the machine takes it, and is nothing once all went', () => {
  const session = new Session('device')
  const id = session.open('acp', new Uint8Array(0), 'interactive')
  drain(session)
  const whole = 3_000_000
  session.send(id, new Uint8Array(whole))
  expect(session.left(id)).toBe(whole)
  drain(session)
  const stopped = session.left(id)
  expect(stopped).toBeGreaterThan(0)
  expect(stopped).toBeLessThan(whole)
  session.receive(writeFrame({ kind: 'credit', id, bytes: 500_000 }))
  drain(session)
  expect(session.left(id)).toBe(stopped - 500_000)
  session.receive(writeFrame({ kind: 'credit', id, bytes: whole }))
  drain(session)
  expect(session.left(id)).toBe(0)
})
