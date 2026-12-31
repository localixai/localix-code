/**
 * The page's microphone and the system's sign of recording: whatever goes wrong once the browser has given
 * the sound, no track of it stays open; and sound the page is not yet let to hear is asked for.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { openMicrophone, refusalOf } from '../src/voice/page-microphone.ts'
import { setWing } from '../src/wing/wing-on.ts'
import { fakeWing } from './support/wing.ts'

type Making = (options: { readonly sampleRate: number }) => object
const real = { navigator: globalThis.navigator, AudioContext: globalThis.AudioContext }

let stopped = 0
let asked = 0
beforeEach(() => {
  stopped = 0
  asked = 0
  const stream = { getTracks: () => [{ stop: () => void (stopped += 1) }] }
  const getUserMedia = async () => {
    asked += 1
    return stream
  }
  const mediaDevices = { getUserMedia }
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices }, configurable: true })
})
afterEach(() => {
  Object.defineProperty(globalThis, 'navigator', { value: real.navigator, configurable: true })
  globalThis.AudioContext = real.AudioContext
})

const node = () => ({
  connect: () => undefined,
  disconnect: () => undefined,
  addEventListener: () => undefined,
})
const given = (make: Making): void => {
  globalThis.AudioContext = function made(options: { readonly sampleRate: number }) {
    return make(options)
  } as unknown as typeof AudioContext
}

/** A context that stands as `state`, and goes on when asked if it `may`. */
function context(state: string, may: boolean, pieces: () => object = node) {
  const did: string[] = []
  const it = {
    state,
    destination: {},
    createMediaStreamSource: node,
    createScriptProcessor: pieces,
    resume: async () => {
      did.push('resume')
      if (!may) return new Promise(() => undefined)
      it.state = 'running'
      return undefined
    },
    close: async () => void did.push('close'),
  }
  given(() => it)
  return did
}

/** Why it did not open. */
const failure = () =>
  openMicrophone(() => undefined).then(
    () => null,
    (error: unknown) => refusalOf(error),
  )

test('sound that cannot be set up leaves no microphone open', async () => {
  given(() => {
    throw new DOMException('', 'NotSupportedError')
  })
  expect([await failure(), stopped]).toEqual(['broken', 1])
})

test('parts that cannot be joined close the sound they were made in', async () => {
  const did = context('running', true, () => {
    throw new Error('no such node')
  })
  expect([await failure(), stopped, did]).toEqual(['broken', 1, ['close']])
})

test('opened with no press of the person’s, it is asked to go on', async () => {
  const did = context('suspended', true)
  const microphone = await openMicrophone(() => undefined)
  expect([did, stopped]).toEqual([['resume'], 0])
  microphone.close()
  expect([did, stopped]).toEqual([['resume', 'close'], 1])
})

test('one that may not go on is no microphone that hears nothing: it is shut, and said', async () => {
  const did = context('suspended', false)
  expect([await failure(), stopped, did]).toEqual(['broken', 1, ['resume', 'close']])
})

test('a microphone the system keeps from the app is told at once, and the page never asks for it', async () => {
  // The engine leaves that question of the page's without an answer, so whoever waits for one listens for good.
  context('running', true)
  const wing = fakeWing()
  const gone = setWing(wing.port)
  wing.hearing(false)
  expect([await failure(), asked]).toEqual(['microphone-refused', 0])
  wing.hearing(true)
  expect([await failure(), asked]).toEqual([null, 1])
  gone()
})
