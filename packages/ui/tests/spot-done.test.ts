/**
 * Localix Wing says that a thing is done as soon as the agent's last call in the app is, and no longer than that holds.
 */
import { expect, test } from 'bun:test'

import { SpotTalk } from '../src/spot/spot-talk.ts'
import { machine, opened, shell } from './support/spot.ts'

test('an agent’s last call is seen as done at once, until it is at something again', () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell(opened())
  at.answer()
  at.tells('s1', { turn: { state: 'running' } as never })
  talk.calls('s1', '/w/shop', false)(true)
  expect(String(talk.state().finished)).toBe('s1')
  talk.calls('s1', '/w/shop', false)(false)
  expect(talk.state().finished).toBeNull()
  talk.calls('s1', '/w/shop', false)(true)
  at.tells('s1', { turn: { state: 'idle' } as never })
  expect(talk.state().finished).toBeNull()
})
