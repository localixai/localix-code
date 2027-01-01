/**
 * A call that is held, ended, left or cut off: no microphone stays open that nobody asked for, no answer is read that was stopped,
 * and "stop" is heard again as soon as it can be.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'

import { callNow, endCall, holdCall } from '../src/voice/call.ts'
import { openSpokenChat } from './support/spoken-chat.tsx'

const { small, composer } = openSpokenChat()

const real = globalThis.AudioContext
globalThis.AudioContext = class extends EventTarget {
  readonly state = 'running'
  close = async () => undefined
} as unknown as typeof AudioContext
afterAll(() => {
  globalThis.AudioContext = real
})

for (const [name, press] of [
  ['held', () => holdCall(true)],
  ['ended', () => endCall()],
] as const)
  test(`${name} in the middle of a sentence, the microphone shuts and the words stay in the message`, async () => {
    const chat = await small(true, true)
    await chat.hears('rename the')
    await act(async () => press())
    expect(composer().voice.phase).toBe('idle')
    expect(chat.types().at(-1)).toBe('voice.cancel')
    expect(composer().draft.text).toBe('rename the')
    expect(chat.prompts()).toEqual([])
  })

test('a new chat that was left before its first message does not take the call along', async () => {
  const fresh = await small(true, true, true)
  const other = await small(false, true)
  expect(callNow()).toMatchObject({ session: fresh.id, held: true })
  expect([other.starts(), composer().voice.phase]).toEqual([0, 'idle'])
})

test('once its first message has gone, the call goes on in the session it opened', async () => {
  const fresh = await small(true, true, true)
  await fresh.says('Rename the file.')
  const opened = await small(false, true)
  expect(callNow()).toMatchObject({ session: opened.id, held: false })
})

test('an answer that was stopped is not read aloud, and the next one is', async () => {
  const chat = await small(true, true, false, true)
  await chat.draws('running')
  await chat.says('Stop.')
  expect(chat.types()).toContain('cancel')
  await chat.draws('idle', '', true)
  expect(chat.said()).toEqual([])
  await chat.draws('running')
  await chat.draws('idle')
  expect(chat.said()).toHaveLength(1)
})

test('a turn that was stopped before the agent said anything is over: the next words are heard', async () => {
  const chat = await small(true, true)
  await chat.says('rename the file')
  await chat.writes(null, 'running')
  expect(composer().voice.phase).toBe('idle')
  await chat.writes(null, 'idle', [], true)
  expect([chat.starts(), composer().voice.waits()]).toEqual([2, true])
  // The next message is waited for anew, though the turn before it was stopped.
  await chat.says('rename it now')
  expect(chat.prompts()).toHaveLength(2)
  expect(chat.starts()).toBe(2)
})

test('"stop" is heard again once the computer is back, and after a voice that fell', async () => {
  const chat = await small(true, true)
  await chat.draws('running')
  const ears = () => chat.types().filter((type) => type === 'voice.start').length
  const before = ears()
  await chat.ends('offline')
  expect(ears()).toBe(before)
  await chat.returns('running')
  expect(ears()).toBe(before + 1)
  // One that falls each time it is opened is not opened for ever.
  for (let time = 0; time < 5; time += 1) await chat.ends('broken')
  expect(ears()).toBe(before + 3)
})
