/**
 * The gate while this device asks to join (the relay's `docs/RELAY.md`, "Enrollment"): the moment
 * the code holds until reaches the view as it is told, and again when the relay says another; a
 * request the account limits says from when it is taken again; each of the relay's reasons is a
 * sentence a person reads, never its code name; and signing out gives the request up.
 */
import { expect, test } from 'bun:test'

import type { Enrolled } from '@localix-code/transport-relay'

import { DESK, setUp } from './support/gate.ts'

test('the code’s deadline reaches the view as it is told, and again when the relay moves it', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  const told: { tell: (at: number) => void } = { tell: () => undefined }
  const gate = s.withDeps({
    enroll: ({ asking, show, until }) => {
      asking()
      until(1_000)
      show(482_913)
      told.tell = until
      return new Promise(() => undefined)
    },
  })
  await gate.start('github')
  s.back()
  void gate.open()
  await gate.ready
  expect(gate.view()).toEqual({ at: 'enrol', code: 482_913, on: ['desk'], until: 1_000 })
  told.tell(2_000)
  expect(gate.view()).toEqual({ at: 'enrol', code: 482_913, on: ['desk'], until: 2_000 })
})

test('a request the account limits says from when a new one is taken', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  const gate = s.withDeps({
    enroll: ({ retryAt }) => {
      retryAt(1_700_000_000_000)
      return Promise.resolve('limited')
    },
  })
  await gate.start('github')
  s.back()
  await gate.open()
  expect(gate.view()).toMatchObject({ at: 'refused', retryAt: 1_700_000_000_000 })
})

const REASONS: readonly Enrolled[] = [
  'approver_gone',
  'unavailable',
  'busy',
  'trust_conflict',
  'timeout',
  'denied',
  'limited',
]

test('each of the relay’s reasons is a sentence a person reads, never its code', async () => {
  const said = new Set<string>()
  for (const reason of REASONS) {
    const s = setUp(() => Promise.resolve([DESK]), reason)
    await s.gate.start('github')
    s.back()
    await s.gate.open()
    const view = s.gate.view()
    if (view.at !== 'refused') throw new Error(`${reason}: not refused`)
    expect(view.why).not.toMatch(/[a-z]+_[a-z]+/)
    expect(view.why).toMatch(/^[A-Z].*\.$/)
    said.add(view.why)
  }
  expect(said.size).toBe(REASONS.length)
})

test('signing out gives the request up; nothing of it is shown after', async () => {
  const s = setUp(() => Promise.resolve([DESK]))
  let signal: AbortSignal | null = null
  const gate = s.withDeps({
    enroll: (ask) => {
      signal = ask.signal
      ask.asking()
      return new Promise((done) =>
        ask.signal.addEventListener('abort', () => done('user'), { once: true }),
      )
    },
  })
  await gate.start('github')
  s.back()
  const pass = gate.open()
  await gate.ready
  await gate.signOut()
  await pass
  expect((signal as AbortSignal | null)?.aborted).toBe(true)
  expect(gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
})
