/**
 * A call taken from another window of the app, whose last word of it comes after: what its source did as it left is taken over, and
 * what the person has done here since stands.
 */
import { afterEach, expect, test } from 'bun:test'

import type { Call } from '../src/voice/call.ts'
import { callNow, endCall, hearHanded, holdCall, silenceCall, takeCall } from '../src/voice/call.ts'
import { CALL, closeOthers, other } from './support/call-way.ts'

let stop = () => undefined as void
afterEach(() => {
  closeOthers()
  endCall()
  stop()
})

const SPEAKS: Call = { ...CALL, speech: 'sp-1', last: 'a1' }

/** This window has taken the call of the other, which is as it was granted. */
async function taken() {
  const source = other(SPEAKS)
  stop = hearHanded('home', ({ ready }) =>
    ready((call, accept) => {
      if (call !== null && accept()) takeCall(call)
    }),
  )
  await source.says({ home: { id: 'other', call: SPEAKS, chat: 's1' } })
  expect(callNow()).toMatchObject({ held: false, speech: 'sp-1' })
  return (call: Partial<Call>) => source.says({ settled: 'other', call: { ...SPEAKS, ...call } })
}

test('a hold and a mute stand, though the answer was heard to its end at the source', async () => {
  const settles = await taken()
  holdCall(true)
  silenceCall(true)
  await settles({ speech: null, last: 'a2' })
  expect(callNow()).toMatchObject({ held: true, silent: true, speech: null, last: 'a2' })
})

test('what the source did as the call left is taken over', async () => {
  const settles = await taken()
  await settles({ speech: null, held: true, spent: 9000 })
  expect(callNow()).toMatchObject({ held: true, spent: 9000, speech: null, session: 's1' })
})
