/**
 * The admission machine (`core/admission.ts`): one attempt goes ticket → socket → challenge →
 * signed proof; a refused ticket, a close, a frame that is no challenge and a challenge that does
 * not come in time each end it; every result of an attempt that was replaced changes nothing.
 */
import { expect, test } from 'bun:test'

import { CHALLENGE_MS, IDLE, dueOf, step } from '../src/core/admission.ts'
import type { Admission, AdmissionEvent } from '../src/core/admission.ts'

const enroll = { purpose: 'enroll' } as const
const CHALLENGE = JSON.stringify({ challenge: 'AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI' })

function run(events: readonly AdmissionEvent[], now = 0): { state: Admission; kinds: string[] } {
  let state = IDLE
  const kinds: string[] = []
  for (const event of events) {
    const next = step(state, event, now)
    state = next.state
    kinds.push(...next.effects.map((effect) => `${effect.kind}:${effect.attempt}`))
  }
  return { state, kinds }
}

test('one attempt asks a ticket, opens with it, signs the challenge and sends the proof', () => {
  const { state, kinds } = run([
    { kind: 'start', attempt: 1, purpose: enroll },
    { kind: 'ticket', attempt: 1, ticket: 't' },
    { kind: 'frame', attempt: 1, text: CHALLENGE },
    { kind: 'signed', attempt: 1, proof: '{"proof":{}}' },
  ])
  expect(kinds).toEqual(['ask_ticket:1', 'open:1', 'sign:1', 'send:1'])
  expect(state).toEqual({ stage: 'admitted', attempt: 1 })
})

test('a refused ticket, a close, no challenge and a late challenge each end the attempt', () => {
  expect(
    run([
      { kind: 'start', attempt: 1, purpose: enroll },
      { kind: 'refused', attempt: 1, status: 403, retryAfter: null, named: true },
    ]).state,
  ).toEqual({
    stage: 'failed',
    attempt: 1,
    failure: { why: 'ticket', status: 403, retryAfter: null, named: true },
  })
  const opened: AdmissionEvent[] = [
    { kind: 'start', attempt: 1, purpose: enroll },
    { kind: 'ticket', attempt: 1, ticket: 't' },
  ]
  expect(
    run([...opened, { kind: 'closed', attempt: 1, code: 4403, reason: '' }]).state,
  ).toMatchObject({
    failure: { why: 'closed', code: 4403 },
  })
  const junk = run([...opened, { kind: 'frame', attempt: 1, text: '{"x":1}' }])
  expect(junk.state).toMatchObject({ failure: { why: 'no_challenge' } })
  expect(junk.kinds).toContain('close:1')
  const waiting = run(opened, 100).state
  expect(dueOf(waiting)).toBe(100 + CHALLENGE_MS)
  expect(step(waiting, { kind: 'due' }, 100 + CHALLENGE_MS - 1).state).toBe(waiting)
  expect(step(waiting, { kind: 'due' }, 100 + CHALLENGE_MS).state).toMatchObject({
    failure: { why: 'timeout' },
  })
})

test('a replaced attempt: its socket is closed and its late results change nothing', () => {
  const { state, kinds } = run([
    { kind: 'start', attempt: 1, purpose: enroll },
    { kind: 'ticket', attempt: 1, ticket: 't' },
    { kind: 'start', attempt: 2, purpose: enroll },
    { kind: 'frame', attempt: 1, text: CHALLENGE },
    { kind: 'signed', attempt: 1, proof: 'p' },
    { kind: 'closed', attempt: 1, code: 1000, reason: '' },
  ])
  expect(kinds).toEqual(['ask_ticket:1', 'open:1', 'close:1', 'ask_ticket:2'])
  expect(state).toEqual({ stage: 'ticket', attempt: 2 })
})
