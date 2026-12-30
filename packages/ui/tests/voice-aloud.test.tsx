/**
 * Answers heard on a call: said once the agent has answered, by who was chosen; while they are heard the message's microphone is
 * shut and "stop" is listened for; and everything that silences them. The page's sound is played by hand.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'

import { setPreference } from '../src/lib/preferences.ts'
import { holdCall, silenceCall } from '../src/voice/call.ts'
import { samplesOf } from '../src/voice/player.ts'
import { openSpokenChat } from './support/spoken-chat.tsx'

const { small, composer } = openSpokenChat()

/** What the page plays, each ended as the test says. */
let playing: EventTarget[] = []
let open = 0
const real = globalThis.AudioContext
globalThis.AudioContext = class {
  readonly currentTime = 0
  readonly destination = {}
  constructor() {
    open += 1
  }
  resume = async () => undefined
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
  playing = []
  setPreference('answersBy', 'female')
})
afterAll(() => {
  globalThis.AudioContext = real
})

const heard = () =>
  act(async () => {
    for (const source of playing.splice(0)) source.dispatchEvent(new Event('ended'))
  })

const talking = () => small(true, true, false, true)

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
  await chat.utters({ at: 'spoken' })
  expect(composer().voice.phase).toBe('idle')
  await heard()
  expect([composer().voice.waits(), open]).toEqual([true, 0])
})

test('what could not be said leaves nobody waiting', async () => {
  const chat = await answered()
  await chat.utters({ at: 'spoken' })
  expect([composer().voice.waits(), open]).toEqual([true, 0])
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

test('with no call, on a muted one, or where nobody is to answer, nothing is said', async () => {
  const quiet = await small(false, true, false, true)
  await quiet.draws('running')
  await quiet.draws('idle')
  const muted = await talking()
  await act(async () => silenceCall(true))
  await muted.draws('running')
  await muted.draws('idle')
  setPreference('answersBy', 'off')
  const nobody = await answered()
  expect([quiet.said(), muted.said(), nobody.said()]).toEqual([[], [], []])
})

test('the samples are read as they are written', () => {
  // 0, 16384 and -32768, the low byte first.
  expect([...samplesOf('AAAAQACA')]).toEqual([0, 0.5, -1])
})
