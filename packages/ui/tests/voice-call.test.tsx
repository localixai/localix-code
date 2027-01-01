/**
 * A call with an agent: begun and ended by the person alone, one at a time; on hold the microphone is shut and the call stands,
 * whatever the agent answers; it goes on in a new session, waits where its chat was left, and ends by itself once it was forgotten.
 */
import { expect, jest, test } from 'bun:test'
import { act } from 'react'

import { sessionId } from '@localix-code/contracts'

import { clockOf } from '../src/voice/call-parts.tsx'
import {
  beginCall,
  callComes,
  callGoesOn,
  callLeaves,
  callNow,
  endCall,
  holdCall,
  talked,
} from '../src/voice/call.ts'
import { openSpokenChat } from './support/spoken-chat.tsx'

const { said, fell, small, composer } = openSpokenChat()

const [one, other] = [sessionId('one'), sessionId('other')]
if (one === null || other === null) throw new Error('no id')

test('what was talked is counted, and a hold is none of it', () => {
  const call = { session: one, begun: 0, since: 10_000, spent: 5000, held: false, small: true }
  expect([talked(call, 12_000), talked({ ...call, held: true }, 99_000)]).toEqual([7000, 5000])
  expect([0, 9000, 75_000, 3_754_000].map(clockOf)).toEqual(['0:00', '0:09', '1:15', '1:02:34'])
})

test('it goes on in the session that is begun, and waits on hold where its chat was left', () => {
  beginCall(one)
  callGoesOn()
  callLeaves(one)
  callComes(other, false)
  expect(callNow()).toMatchObject({ session: other, held: false })
  callLeaves(other)
  callComes(one, false)
  expect(callNow()).toMatchObject({ session: other, held: true })
  // Over other apps there is one window, and the call is of what stands in it.
  callComes(one, true)
  expect(callNow()?.session).toBe(one)
  endCall()
  callGoesOn()
  callComes(other, false)
  expect(callNow()).toBeNull()
})

test('a call started with a draft waits and manual dictation never sends the draft', async () => {
  const chat = await small(false, true)
  await act(async () => composer().type({ text: 'Keep', parts: [] }, 4))
  await act(async () => beginCall(chat.id))
  expect([chat.starts(), composer().draft.text]).toEqual([0, 'Keep'])
  await act(async () => composer().voice.start())
  await chat.speaks('this')
  await act(async () => composer().voice.finish())
  await chat.finishes('this')
  expect([chat.prompts(), composer().draft.text.trim()]).toEqual([[], 'Keep this'])
  await act(async () => composer().type({ text: '', parts: [] }, 0))
  expect(composer().voice.waits()).toBe(true)
})

test('begun, it listens at once; on hold nothing is heard until the person goes on', async () => {
  const chat = await small(false)
  expect(chat.starts()).toBe(0)
  await act(async () => beginCall(chat.id))
  expect(composer().voice.waits()).toBe(true)
  await act(async () => holdCall(true))
  expect(composer().voice.phase).toBe('idle')
  await chat.draws('running')
  await chat.draws('idle')
  expect(chat.starts()).toBe(1)
  await act(async () => holdCall(false))
  expect([chat.starts(), composer().voice.waits()]).toEqual([2, true])
})

test('“stop listening” holds it and “hang up” ends it, at work and over a question too', async () => {
  for (const [state, asks] of [
    ['idle', false],
    ['running', false],
    ['running', true],
  ] as const) {
    const chat = await small()
    await chat.draws(state, asks)
    await chat.says('Stop listening.')
    expect([state, asks, callNow()?.held, composer().voice.phase]).toEqual([
      state,
      asks,
      true,
      'idle',
    ])
    await act(async () => holdCall(false))
    await chat.says('Hang up.')
    expect([callNow(), chat.prompts(), chat.types().includes('cancel'), said]).toEqual([
      null,
      [],
      false,
      [],
    ])
  }
}, 15_000)

test('in a chat thanks ends it, and is no message', async () => {
  const chat = await small(true, true)
  await chat.says('Thanks')
  expect([callNow(), chat.prompts()]).toEqual([null, []])
})

test('a microphone that cannot be had is told once, and the call waits', async () => {
  const chat = await small()
  await chat.ends('microphone-refused')
  expect([fell, callNow()?.held, chat.starts()]).toEqual([['microphone-refused'], true, 1])
})

test('a voice that has lasted its longest is followed by another, and nothing is said of it', async () => {
  const chat = await small()
  await chat.ends('too-long')
  expect([fell, callNow()?.held, chat.starts()]).toEqual([[], false, 2])
})

test('a new chat keeps its call as its first message makes a session of it', async () => {
  // It is gone as its first message goes, before anything of that is drawn.
  const chat = await small(true, true, true)
  await chat.says('Open Safari')
  expect(chat.prompts()).toHaveLength(1)
  const became = await small(false, true)
  expect([callNow()?.session, callNow()?.held]).toEqual([became.id, false])
  await became.draws('running')
  await became.draws('idle')
  expect(composer().voice.waits()).toBe(true)
  // One that was talked in is left by the person: the call waits there.
  const next = await small(false, true)
  expect([callNow()?.session === became.id, callNow()?.held, next.starts()]).toEqual([
    true,
    true,
    0,
  ])
})

test('forgotten, it ends by itself', async () => {
  jest.useFakeTimers()
  try {
    await small()
    await act(async () => void jest.advanceTimersByTime(9 * 60_000))
    expect(callNow()).not.toBeNull()
    await act(async () => void jest.advanceTimersByTime(2 * 60_000))
    expect(callNow()).toBeNull()
  } finally {
    jest.useRealTimers()
  }
})

test('a thing that can be done there is done by its name', async () => {
  const chat = await small()
  await chat.says('Translate.')
  expect([said, chat.prompts()]).toEqual([['translate'], []])
})

test('after a button of the window was pressed it listens on, and what is attached stays', async () => {
  const chat = await small()
  const picture = { kind: 'image', mime: 'image/png', data: 'aGk=', name: null } as const
  await act(async () => composer().restore([picture]))
  await act(async () => composer().voice.start())
  await chat.says('Press Subscribe')
  expect(chat.prompts()).toEqual([])
  expect(composer().draft.parts).toHaveLength(1)
  const plain = await small()
  await plain.says('Press Subscribe')
  expect([plain.prompts(), composer().voice.waits()]).toEqual([[], true])
})

for (const [name, does] of [
  ['something was written', () => composer().type({ text: 'my own', parts: [] }, 6)],
  ['the call was held', () => holdCall(true)],
  ['another call was begun', () => (endCall(), beginCall(composer().id))],
] as const)
  test(`what was looked for is not sent by itself once ${name}`, async () => {
    const chat = await small()
    await chat.says('Press later')
    await act(async () => does())
    await chat.findsNone()
    expect(chat.prompts()).toEqual([])
    // No word is lost: it stands in the message.
    expect(composer().draft.text).toContain('Press later')
  })

test('what is called so nowhere is sent as it was said', async () => {
  const chat = await small()
  await chat.says('Press Atlantis')
  expect(chat.prompts()).toEqual([[{ kind: 'text', text: 'Press Atlantis' }]])
})
