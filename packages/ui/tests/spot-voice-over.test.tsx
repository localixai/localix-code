/**
 * A question of another chat stands over Wing while a call goes on in the chat under it: what answers it is its answer, and no
 * message of that other chat's; all else that is said goes on to the agent of the call.
 */
import { afterAll, afterEach, expect, setSystemTime, test } from 'bun:test'
import type { VoiceView } from '@localix-code/contracts'
import { act } from 'react'

import { dropHandsAsk, handsAskNow } from '../src/spot/hands-ask.ts'
import { beginCall, endCall } from '../src/voice/call.ts'
import { openPage } from './support/page.ts'
import { drawnSpot, known } from './support/spot-drawn.ts'

const page = openPage()
const query = globalThis.matchMedia
globalThis.matchMedia = page.matchMedia.bind(page) as unknown as typeof matchMedia

let stop = () => {}
afterEach(async () => {
  setSystemTime()
  await act(async () => {
    stop()
    dropHandsAsk(known('s2'))
    endCall()
  })
  document.body.innerHTML = ''
})
afterAll(async () => {
  globalThis.matchMedia = query
  await page.happyDOM.close()
})

const VOICE: VoiceView = {
  engine: { at: 'ready' },
  packs: [],
  languages: ['en'],
  microphone: true,
  speech: null,
  hears: null,
}

/** Wing with its chat on a call, whose microphone is open. */
async function onCall() {
  const at = await drawnSpot('idle', VOICE)
  ;({ stop } = at)
  await at.calls(1)
  await act(async () => beginCall(known('s1')))
  const voice = () => at.posted.flatMap((it) => (it.type === 'voice.start' ? [it.id] : [])).at(-1)
  const tells = (said: object) =>
    act(async () => at.store.receive({ type: 'voice', id: voice() ?? '', said } as never))
  expect(voice()).toBeDefined()
  return {
    ...at,
    begins: (open: string) => tells({ at: 'heard', settled: '', open, level: 0.5, done: null }),
    ends: (text: string) => tells({ at: 'finished', text }),
    prompts: () => at.posted.filter(({ type }) => type === 'prompt').length,
    asked: () => handsAskNow(known('s2')) !== null,
    /** The question has stood long enough for an answer to be meant for it. */
    passes: () => setSystemTime(Date.now() + 1000),
  }
}

test('a yes is the answer of the question that stands over the call, and no message', async () => {
  const { asks, passes, begins, ends, asked, prompts } = await onCall()
  await asks()
  passes()
  await begins('Yes')
  await ends('Yes.')
  expect([asked(), prompts()]).toEqual([false, 0])
  // With that answered the next one is of the call's own chat.
  await begins('Yes')
  await ends('Yes.')
  expect(prompts()).toBe(1)
})

test('what is no answer to it, and what was begun before it came, is of the call', async () => {
  const { asks, passes, begins, ends, asked, prompts } = await onCall()
  await begins('Yes')
  await asks()
  passes()
  await ends('Yes.')
  expect([asked(), prompts()]).toEqual([true, 1])
  await begins('Rename')
  await ends('Rename the file.')
  expect(asked()).toBe(true)
})
