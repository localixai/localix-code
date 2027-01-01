/**
 * A call, and a message that is being spoken, goes with the person between Localix Code and the small window: offered as they leave, taken only by the window they are at, and
 * never lost on the way. The other window is a channel of the same name, as another page of the app has.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'

import { setPreference } from '../src/lib/preferences.ts'
import {
  beginCall,
  callNow,
  endCall,
  holdCall,
  shrinkCall,
  silenceCall,
} from '../src/voice/call.ts'
import { isSpokenTo, recordsHere, recordsOff } from '../src/voice/recording.ts'
import { followCallWay } from '../src/wing/call-way.ts'
import { setWing } from '../src/wing/wing-on.ts'
import { NEW_CHAT_DRAFT } from '../src/workspace/new-work.ts'
import { CALL, closeOthers, other, told } from './support/call-way.ts'
import { openPage } from './support/page.ts'
import { MAIL, machine, opened } from './support/spot.ts'
import { begun, turn } from './support/spot-begun.ts'
import { fakeWing } from './support/wing.ts'

const page = openPage()
afterAll(() => page.close())
const stops: (() => void)[] = []

afterEach(() => {
  closeOthers()
  endCall()
  recordsOff()
  for (const stop of stops.splice(0)) stop()
  setPreference('smallWindow', false)
})

async function code(isFront = true) {
  const at = machine()
  const front = new EventTarget()
  setPreference('smallWindow', true)
  stops.push(setWing(fakeWing().port))
  await told()
  let has = isFront
  stops.push(followCallWay(at.store, { front, isFront: () => has }))
  const goes = (kind: 'blur' | 'focus') => {
    has = kind === 'focus'
    front.dispatchEvent(new Event(kind))
    return told()
  }
  return { ...at, goes }
}

test('left for another app, Localix Code offers its call, and has it until it is taken', async () => {
  const wing = other()
  const { goes } = await code()
  await goes('blur')
  expect(wing.heard).toEqual([])
  beginCall(CALL.session)
  await goes('blur')
  expect(wing.heard.at(-1)).toMatchObject({ away: { chat: null, call: { session: 's1' } } })
  expect(callNow()).not.toBeNull()
  await wing.accepts()
  expect(callNow()).toBeNull()
})

test('with the small window off the call stays where it is', async () => {
  const wing = other()
  const { goes } = await code()
  setPreference('smallWindow', false)
  beginCall(CALL.session)
  await goes('blur')
  expect(wing.heard).toEqual([{ here: true }])
})

test('back in Localix Code the window that has the keys takes it, with the chat it goes to', async () => {
  const wing = other()
  await code()
  await wing.says({ home: { id: 'other', call: CALL, chat: 'c9' } })
  expect(callNow()).toMatchObject({ session: 'c9', spent: 5000 })
  expect(wing.heard.at(-1)).toMatchObject({ here: true, id: 'other' })
})

test('told before it has the keys it takes the call as they come, and one never in front does not', async () => {
  const wing = other()
  const { goes } = await code(false)
  await wing.says({ home: { id: 'other', call: CALL, chat: null } })
  expect(callNow()).toBeNull()
  await goes('focus')
  // No chat is open there: it is a new one's.
  expect(String(callNow()?.session)).toBe(NEW_CHAT_DRAFT)
})

test('the small window opens over the app the person went to, and takes the call once it is there', async () => {
  const big = other()
  const { tell, talk, asks, due, called, tells } = begun()
  stops.push(talk.stop)
  await asks(MAIL, 1, 's1', false)
  tells('s1', turn('idle'))
  called.length = 0
  await big.says({ away: { id: 'other', call: CALL, chat: 's1' } })
  expect([called, callNow()]).toEqual([[], null])
  for (const each of due.splice(0)) each()
  expect(called).toContain('open null unasked')
  tell(opened(MAIL, 2, null, false))
  await told()
  expect(callNow()).toMatchObject({ session: 's1', small: true, spent: 5000 })
  expect(big.heard.at(-1)).toMatchObject({ here: true, id: 'other' })
  // They come back to Localix Code: it is offered there, with its chat.
  tell({ kind: 'home' })
  await told()
  expect(big.heard.at(-1)).toMatchObject({ home: { chat: 's1' } })
})

/** The small window with a call whose session the person has unfolded; `running`, its agent is at work. */
async function unfolded(state: 'idle' | 'running', session = CALL.session) {
  const at = begun()
  stops.push(at.talk.stop)
  await at.asks(MAIL, 1, 's1', state === 'idle')
  at.tell(opened(MAIL, 2, null))
  beginCall(session)
  shrinkCall(false)
  at.called.length = 0
  at.due.length = 0
  return at
}

test.each(['idle', 'running'] as const)(
  'a click in the app under an unfolded call brings its card back: %s',
  async (state) => {
    const { tell, talk } = await unfolded(state)
    tell({ kind: 'touched', opening: 2 })
    await told()
    expect([talk.state().stage, callNow()?.small]).toEqual(['open', true])
  },
)

test('a message that is half written keeps the call unfolded, until its agent is at work', async () => {
  const { tell, tells, writes } = await unfolded('idle')
  writes('s1', 'and then')
  tell({ kind: 'touched', opening: 2 })
  await told()
  expect(callNow()?.small).toBe(false)
  tells('s1', turn('running'))
  tell({ kind: 'touched', opening: 2 })
  await told()
  expect(callNow()?.small).toBe(true)
})

test('on to another app the call goes as its card', async () => {
  const { tell, talk, due } = await unfolded('idle')
  tell({ kind: 'closed' })
  due.shift()?.()
  tell(opened(MAIL, 3, null, false))
  expect([talk.state().opening, callNow()?.small]).toEqual([3, true])
})

test('Fold brings the card back, and opens no window anew', async () => {
  const { talk, called } = await unfolded('running')
  talk.leave()
  expect([talk.state().stage, callNow()?.small, called]).toEqual(['open', true, []])
})

/** A message is spoken in this page: how often it was ended. */
function records() {
  let ended = 0
  const stop = recordsHere({ finish: () => void (ended += 1) })
  stops.push(stop)
  return { ended: () => ended, stop }
}

test('left for another app, a message that is being spoken is offered too, and ends as it is heard there', async () => {
  const wing = other()
  const { goes } = await code()
  const voice = records()
  await goes('blur')
  expect(wing.heard.at(-1)).toMatchObject({ away: { call: null, chat: null } })
  expect(voice.ended()).toBe(0)
  const id = await wing.accepts()
  expect(voice.ended()).toBe(1)
  voice.stop()
  expect(isSpokenTo()).toBe(false)
  await goes('blur')
  expect(wing.heard.at(-1)).toEqual({ settled: id })
})

test('a message that is being spoken goes with the person over the apps, and home, and is no call', async () => {
  const big = other()
  const { tell, talk, asks, due, called } = begun()
  stops.push(talk.stop)
  await asks(MAIL, 1, 's1', true)
  tell(opened(MAIL, 2, null))
  const voice = records()
  let kept = 0
  const heard = { keep: () => void (kept += 1), waits: () => false }
  talk.voice.heard(heard as unknown as Parameters<typeof talk.voice.heard>[0])
  const { drawn } = talk.state()
  called.length = 0
  due.length = 0
  tell({ kind: 'closed' })
  // It stays in sight and open on the way, and the voice in it never stops.
  expect([talk.state().stage, called]).toEqual(['open', ['folds']])
  due.shift()?.()
  expect(called).toContain('open null unasked')
  tell(opened(MAIL, 3, null, false))
  await told()
  expect(talk.state()).toMatchObject({ stage: 'open', opening: 3, drawn, speaks: true })
  for (const each of due.splice(0)) each()
  expect([talk.state().stage, kept, callNow()]).toEqual(['open', 0, null])
  tell({ kind: 'home' })
  await told()
  expect(big.heard.at(-1)).toMatchObject({ home: { call: null } })
  // The window is out of sight a moment later: it does not come back over Localix Code.
  called.length = 0
  tell({ kind: 'closed' })
  for (const each of due.splice(0)) each()
  expect(called).not.toContain('open null unasked')
  voice.stop()
})

test('where the window does not open over the next app it folds, with what was heard kept', async () => {
  const { tell, talk, asks, due } = begun()
  stops.push(talk.stop)
  await asks(MAIL, 1, 's1', true)
  tell(opened(MAIL, 2, null))
  due.length = 0
  const voice = records()
  let kept = 0
  const heard = { keep: () => void (kept += 1), waits: () => false }
  talk.voice.heard(heard as unknown as Parameters<typeof talk.voice.heard>[0])
  tell({ kind: 'closed' })
  for (const each of due.splice(0)) each()
  expect([talk.state().stage, kept]).toEqual(['gone', 1])
  voice.stop()
})

test('the small window takes the latest hold and mute, never an old offer after returning or hanging up', async () => {
  const wing = other()
  const { goes } = await code()
  beginCall(CALL.session)
  await goes('blur')
  const id = wing.away()
  holdCall(true)
  silenceCall(true)
  const ready = { id, claim: 'wing' }
  await wing.says({ ready })
  expect(wing.heard.at(-1)).toMatchObject({ grant: ready, call: { held: true, silent: true } })
  await goes('focus')
  expect(wing.heard.at(-1)).toEqual({ withdrawn: id })
  await wing.says({ here: true, ...ready })
  expect(callNow()?.held).toBe(true)
  await goes('blur')
  const last = wing.away()
  endCall()
  await wing.says({ ready: { id: last, claim: 'late' } })
  expect(wing.heard.at(-1)).toEqual({ withdrawn: last })
})

test('a window focused second never takes the same call or replaces a newer one', async () => {
  const wing = other()
  const { goes } = await code(false)
  await wing.says({ home: { id: 'other', call: CALL, chat: 's1' } })
  await wing.says({ here: true, id: 'other', claim: 'the first window' })
  await goes('focus')
  expect(callNow()).toBeNull()
  await goes('blur')
  await wing.says({ home: { id: 'other', call: CALL, chat: 's1' } })
  beginCall(CALL.session)
  await goes('focus')
  expect(callNow()?.begun).not.toBe(CALL.begun)
})

test('a switch between other apps cannot restart a call ended on the way', async () => {
  const { tell, due } = await unfolded('idle')
  tell({ kind: 'closed' })
  due.shift()?.()
  endCall()
  tell(opened(MAIL, 3, null, false))
  expect(callNow()).toBeNull()
})

test('changing chats after blur withdraws a dictation while the draft stays in its own chat', async () => {
  const wing = other()
  const { goes, opens, store } = await code()
  opens('s1')
  const voice = records()
  store.host.writeDraft('s1', { text: 'First this', parts: [] })
  await goes('blur')
  const id = wing.away()
  opens('s2')
  await wing.says({ ready: { id, claim: 'late' } })
  expect(wing.heard.at(-1)).toEqual({ withdrawn: id })
  expect(voice.ended()).toBe(0)
  expect(store.host.readDraft('s1').text).toBe('First this')
})

test('a simultaneous return before acknowledgement keeps the call only at the source', async () => {
  const wing = other()
  await code()
  await wing.says({ home: { id: 'other', call: CALL, chat: 's1' } })
  expect(callNow()?.begun).toBe(1)
  await wing.says({ withdrawn: 'other' })
  expect(callNow()).toBeNull()
})

test('a return before the acknowledgement leaves the answer that is being said to the source', async () => {
  const speaks = { ...CALL, speech: 'sp-1', last: 'a1' }
  const wing = other(speaks)
  await code()
  await wing.says({ home: { id: 'other', call: speaks, chat: 's1' } })
  expect(callNow()?.speech).toBe('sp-1')
  await wing.says({ withdrawn: 'other' })
  expect(callNow()).toBeNull()
  // Its player is there, and so is the call: it goes on to its end.
  expect(wing.heard).not.toContainEqual({ quiet: 'sp-1' })
})

test('back before the small window opens: nothing comes up over the app', async () => {
  const big = other()
  const { talk, due, called } = begun()
  stops.push(talk.stop)
  await big.says({ away: { id: 'other', call: CALL, chat: 's1' } })
  await big.says({ withdrawn: 'other' })
  for (const each of due.splice(0)) each()
  expect(called).not.toContain('open null unasked')
})
