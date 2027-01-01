/**
 * A call that left for the small window and is not seen there: where it cannot open, or has no session for it in time, it is on hold in the
 * window it was in, and where the session only comes late it is taken then.
 */
import { afterEach, expect, test } from 'bun:test'

import { beginCall, callNow, endCall, hands } from '../src/voice/call.ts'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { CALL, closeOthers, other, told } from './support/call-way.ts'
import { MAIL, machine, opened, shell } from './support/spot.ts'

const stops: (() => void)[] = []
afterEach(() => {
  closeOthers()
  endCall()
  for (const stop of stops.splice(0)) stop()
})

/** The small window as the app starts: it has no session yet, and the other window offers it a call in a new chat. */
async function offered() {
  const at = machine()
  const { port, tell, called } = shell()
  const due: (() => void)[] = []
  const wait = (run: () => void) => (due.push(run), () => undefined)
  const talk = new SpotTalk(at.store, port, wait)
  stops.push(talk.stop)
  const big = other()
  await big.says({ away: { id: 'other', call: CALL, chat: null } })
  const passes = () => {
    for (const each of due.splice(0)) each()
    return told()
  }
  await passes()
  expect(called).toContain('open null unasked')
  return { ...at, tell, talk, big, passes }
}

test('a session that comes after the small window has opened takes the call then', async () => {
  const { tell, answer, big, talk } = await offered()
  tell(opened(MAIL, 1, null, false))
  await told()
  expect([talk.state().session, callNow()]).toEqual([null, null])
  answer()
  await told()
  expect(callNow()).toMatchObject({ session: 's1', spent: 5000 })
  expect(big.heard.at(-1)).toMatchObject({ here: true, id: 'other' })
})

test('one that does not come in time is not waited for, and the other window is told', async () => {
  const { tell, answer, big, passes } = await offered()
  tell(opened(MAIL, 1, null, false))
  await passes()
  expect(big.heard.at(-1)).toEqual({ cannot: 'other' })
  answer()
  await told()
  expect(callNow()).toBeNull()
})

test('folded before its session has come, the small window takes no call', async () => {
  const { tell, answer } = await offered()
  tell(opened(MAIL, 1, null, false))
  tell({ kind: 'closed' })
  answer()
  await told()
  expect(callNow()).toBeNull()
})

test('where it does not open the other window is told', async () => {
  const { tell, big } = await offered()
  tell({ kind: 'unopened' })
  await told()
  expect(big.heard.at(-1)).toEqual({ cannot: 'other' })
})

test('a call nobody would see is on hold where it was; one that was taken back or hung up is let be', async () => {
  const wing = other()
  beginCall(CALL.session)
  hands('away', 's1')
  await told()
  const first = wing.away()
  hands('away', 's1')
  await wing.says({ cannot: first })
  expect(callNow()?.held).toBe(false)
  await wing.says({ cannot: wing.away() })
  expect(callNow()?.held).toBe(true)
})
