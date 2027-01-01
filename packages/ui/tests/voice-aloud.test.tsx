/**
 * Answers heard on a call: said once the agent has answered, by who was chosen; while they are heard the message's microphone is
 * shut and "stop" is listened for; and everything that silences them. The page's sound is played by hand.
 */
import { afterAll, afterEach, expect, jest, test } from 'bun:test'
import { act } from 'react'

import { setPreference } from '../src/lib/preferences.ts'
import { toastNow } from '../src/toast/store.ts'
import { beginCall, callNow, hands, holdCall, silenceCall, takeCall } from '../src/voice/call.ts'
import { samplesOf } from '../src/voice/player.ts'
import { closeOthers, other, told } from './support/call-way.ts'
import { openSpokenChat } from './support/spoken-chat.tsx'

const { small: smallWindow, composer, fell } = openSpokenChat()

/** What the page plays, each ended as the test says; `held`, the browser or the system holds the sound back. */
let playing: EventTarget[] = []
let open = 0
let held = false
let cuts = () => undefined as void
const real = globalThis.AudioContext
globalThis.AudioContext = class extends EventTarget {
  readonly currentTime = 0
  readonly destination = {}
  constructor() {
    super()
    open += 1
    cuts = () => {
      held = true
      this.dispatchEvent(new Event('statechange'))
    }
  }
  get state() {
    return held ? 'suspended' : 'running'
  }
  resume = () => (held ? new Promise(() => undefined) : Promise.resolve())
  close = async () => void (open -= 1)
  createBuffer = (_: number, length: number, rate: number) => ({
    duration: length / rate,
    copyToChannel: () => undefined,
  })
  createBufferSource = () => {
    const source = Object.assign(new EventTarget(), {
      connect: () => undefined,
      start: () => void playing.push(source),
    })
    return source
  }
} as unknown as typeof AudioContext

afterEach(() => {
  closeOthers()
  playing = []
  held = false
  setPreference('answersBy', 'female')
})
afterAll(() => {
  globalThis.AudioContext = real
})

const heard = () =>
  act(async () => {
    for (const source of playing.splice(0)) source.dispatchEvent(new Event('ended'))
  })

const WHOLE = { at: 'spoken', failed: false } as const
const talking = () => smallWindow(true, true, false, true)

async function answered() {
  const chat = await talking()
  await chat.draws('running')
  await chat.draws('idle')
  return chat
}

test('an answer is said by who was chosen, and the microphone is open again once it was heard', async () => {
  setPreference('answersBy', 'male')
  const chat = await answered()
  expect(chat.said()).toMatchObject([{ text: 'Done.', speaker: 'male', language: 'en' }])
  expect(composer().voice.phase).toBe('idle')
  await chat.utters({ at: 'spoke', data: 'AAA=' })
  await chat.utters(WHOLE)
  expect(composer().voice.phase).toBe('idle')
  await heard()
  expect([composer().voice.waits(), open]).toEqual([true, 0])
})

test('the opening is said while the agent writes the rest, once, and the microphone waits for both', async () => {
  const chat = await talking()
  await chat.writes('Draft saved. Nothing')
  expect(chat.said()).toEqual([])
  await chat.writes('Draft saved. Nothing sent.\n\nThe details')
  expect(chat.said()).toMatchObject([{ text: 'Draft saved. Nothing sent.' }])
  await chat.utters({ at: 'spoke', data: 'AAA=' })
  await chat.utters(WHOLE)
  await heard()
  expect(composer().voice.phase).toBe('idle')
  await chat.writes('Draft saved. Nothing sent.\n\nThe details are here.', 'idle')
  expect([chat.said().length, composer().voice.waits()]).toEqual([1, true])
})

test('what the agent says between its steps and what it says at the end are each said in their turn', async () => {
  const chat = await talking()
  await chat.writes('I found it. The cache is old. Now I mend it.')
  const step = { id: 'b', markdown: 'Mended.', subagent: null }
  await chat.writes('I found it. The cache is old. Now I mend it.', 'idle', [step])
  // The first is still heard: the second waits for its end.
  expect(chat.said()).toHaveLength(1)
  await chat.utters(WHOLE)
  expect(chat.said().map(({ text }) => text)).toEqual(['I found it. The cache is old.', 'Mended.'])
  await chat.utters(WHOLE)
  expect(chat.said()).toHaveLength(2)
})

test('a stop, and the next message, silence what is said while the agent still writes', async () => {
  const chat = await talking()
  await chat.writes('Draft saved. Nothing sent. And')
  await chat.writes('Draft saved. Nothing sent. And', 'idle', [], true)
  expect(chat.types().filter((type) => type === 'voice.hush')).toHaveLength(1)
  await chat.writes('Draft saved. Nothing sent. And', 'idle', [], false)
  expect(chat.said()).toHaveLength(1)
  const next = await talking()
  await next.writes('Draft saved. Nothing sent. And')
  await next.writes('Draft saved. Nothing sent. And', 'running', [{ echo: 'n', parts: [] }])
  expect(next.types()).toContain('voice.hush')
})

test('an answer that stood before the call, or came on a muted one, is not read afterwards', async () => {
  const chat = await smallWindow(false, true, false, true)
  await chat.writes('Long done.', 'idle')
  await act(async () => beginCall(chat.id))
  await chat.writes('Long done.', 'idle')
  await act(async () => silenceCall(true))
  await chat.writes('Said to nobody. It was muted. So', 'running')
  await chat.writes('Said to nobody. It was muted. So', 'idle')
  await act(async () => silenceCall(false))
  expect(chat.said()).toEqual([])
})

test('a call begun before the chat is here reads nothing of what was said in it', async () => {
  const chat = await smallWindow(true, true, false, 'cold')
  await chat.writes('An old answer.', 'idle')
  expect(chat.said()).toEqual([])
  await chat.draws('running')
  await chat.writes('A new answer.', 'idle')
  expect(chat.said().map(({ text }) => text)).toEqual(['A new answer.'])
})

test('an answer that stood before the call is not read as new once its agent has told the chat again by other names', async () => {
  const chat = await smallWindow(false, true, false, true)
  await chat.writes('Long done.', 'idle')
  await act(async () => beginCall(chat.id))
  await chat.draws('idle')
  await chat.retold()
  expect(chat.said()).toEqual([])
  // The same words as an answer to another message are new.
  await chat.draws('running')
  await chat.writes('Long done.', 'idle')
  expect(chat.said().map(({ text }) => text)).toEqual(['Long done.'])
})

test('what could not be said leaves nobody waiting, and the person is told once, where they are', async () => {
  const chat = await answered()
  await chat.utters({ at: 'spoken', failed: true })
  expect([composer().voice.waits(), open]).toEqual([true, 0])
  expect(toastNow()).toMatchObject({ text: 'The answer was not read aloud', look: 'calm' })
  const small = await smallWindow(true, false, false, true)
  await small.draws('running')
  await small.draws('idle')
  await small.utters({ at: 'spoken', failed: true })
  expect(fell).toEqual(['unsaid'])
})

test('sound that is held back, from the first or in the middle, does not hold the call', async () => {
  for (const isCut of [false, true]) {
    held = !isCut
    jest.useFakeTimers()
    try {
      const chat = await answered()
      await chat.utters({ at: 'spoke', data: 'AAA=' })
      if (isCut) await act(async () => cuts())
      expect([open, composer().voice.waits()]).toEqual([1, false])
      await act(async () => void jest.advanceTimersByTime(3100))
      expect([open, composer().voice.waits()]).toEqual([0, true])
      expect(chat.types()).toContain('voice.hush')
    } finally {
      jest.useRealTimers()
    }
  }
})

test('a hold, the mute and the next work each silence it at once', async () => {
  for (const silences of [() => holdCall(true), () => silenceCall(true)]) {
    const chat = await answered()
    await chat.utters({ at: 'spoke', data: 'AAA=' })
    await act(async () => silences())
    expect([chat.types().includes('voice.hush'), open]).toEqual([true, 0])
  }
  const chat = await answered()
  await chat.draws('running')
  expect([chat.types().includes('voice.hush'), open]).toEqual([true, 0])
})

test('"stop" silences it and is no message', async () => {
  const chat = await answered()
  await chat.utters({ at: 'spoke', data: 'AAA=' })
  expect(chat.likely()).toContain('stop')
  await chat.says('Stop.')
  expect([chat.types().includes('voice.hush'), chat.prompts(), open]).toEqual([true, [], 0])
})

test('with no call, or on a muted one, nothing is said', async () => {
  const quiet = await smallWindow(false, true, false, true)
  await quiet.draws('running')
  await quiet.draws('idle')
  const muted = await talking()
  await act(async () => silenceCall(true))
  await muted.draws('running')
  await muted.draws('idle')
  expect([quiet.said(), muted.said()]).toEqual([[], []])
})

test('the samples are read as they are written', () => {
  // 0, 16384 and -32768, the low byte first.
  expect([...samplesOf('AAAAQACA')]).toEqual([0, 0.5, -1])
})

test('moving a speaking call to the small window and back keeps a single player and no second microphone', async () => {
  const small = other()
  const chat = await answered()
  await chat.utters({ at: 'spoke', data: 'AAA=' })
  const call = callNow()
  if (!call) throw new Error('call missing')
  hands('away', call.session)
  await told()
  await act(async () => {
    await small.accepts()
  })
  expect(callNow()).toBeNull()
  expect(open).toBe(1)
  await act(async () => takeCall({ ...call, small: false }))
  expect(composer().voice.waits()).toBe(false)
  await chat.utters(WHOLE)
  await heard()
  expect([chat.said().length, composer().voice.waits(), open]).toEqual([1, true, 0])
})

test('no microphone opens for a message between work and playback', async () => {
  const chat = await talking()
  await chat.draws('running')
  const before = chat.starts()
  await chat.draws('idle')
  expect(chat.starts()).toBe(before)
  await chat.utters(WHOLE)
  expect(chat.starts()).toBe(before + 1)
})

test('the other window can skip just this answer, never a later one', async () => {
  const small = other()
  const chat = await answered()
  const quiet = callNow()?.speech
  expect(quiet).toBeTruthy()
  await act(async () => small.says({ quiet }))
  expect([open, composer().voice.waits()]).toEqual([0, true])
  await chat.draws('running')
  await chat.draws('idle')
  await act(async () => small.says({ quiet }))
  expect([chat.said().length, open]).toEqual([2, 1])
  await chat.utters(WHOLE)
})
