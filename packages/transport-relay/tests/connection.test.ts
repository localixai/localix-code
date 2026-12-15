/**
 * The connection machine (`core/connection.ts`): one attempt goes trust → admission → `IK` →
 * peer → connected; each failure ends it with its kind, retrying kinds `disconnected`, the others
 * `blocked`; the end is said once whatever closes it; a replaced attempt's results change
 * nothing; a missing answer times out.
 */
import { expect, test } from 'bun:test'

import { ANSWER_MS, DISCONNECTED, connectionDue, stepConnection } from '../src/core/connection.ts'
import type { Connection, ConnectionEvent } from '../src/core/connection.ts'
import { closeKind, statusKind } from '../src/core/failure.ts'

const CHALLENGE = JSON.stringify({ challenge: 'AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI' })

function run(events: readonly ConnectionEvent[], from: Connection = DISCONNECTED, now = 0) {
  let connection = from
  const effects: string[] = []
  for (const event of events) {
    const next = stepConnection(connection, event, now)
    connection = next.connection
    effects.push(
      ...next.effects.map((effect) =>
        effect.kind === 'admission'
          ? `admission.${effect.effect.kind}`
          : effect.kind === 'end'
            ? `end:${effect.why}`
            : effect.kind,
      ),
    )
  }
  return { connection, effects }
}

const admitted = (attempt: number): ConnectionEvent[] => [
  { kind: 'connect', attempt, machine: 'm1' },
  { kind: 'trust_checked', attempt, failure: null, local: false },
  { kind: 'admission', attempt, event: { kind: 'ticket', attempt: 1, ticket: 't' } },
  { kind: 'admission', attempt, event: { kind: 'frame', attempt: 1, text: CHALLENGE } },
  { kind: 'admission', attempt, event: { kind: 'signed', attempt: 1, proof: 'p' } },
]

test('one attempt goes from the log to connected', () => {
  const { connection, effects } = run([
    ...admitted(1),
    { kind: 'answered', attempt: 1, route: 'relay' },
    { kind: 'peer_checked', attempt: 1, failure: null },
  ])
  expect(connection.stage).toBe('connected')
  expect(effects).toEqual([
    'check_trust',
    'admission.ask_ticket',
    'admission.open',
    'admission.sign',
    'admission.send',
    'begin_ik',
    'check_peer',
    'deliver',
  ])
})

test('each failure has its kind: trust and protocol block, the rest disconnect; the end is said once', () => {
  const removed = run([...admitted(1), { kind: 'closed', attempt: 1, code: 4410, route: 'relay' }])
  expect(removed.connection).toMatchObject({ stage: 'blocked', failure: { kind: 'trust' } })
  expect(removed.effects.filter((one) => one.startsWith('end'))).toEqual(['end:trust'])
  const again = run(
    [
      { kind: 'closed', attempt: 1, code: 1006, route: 'relay' },
      { kind: 'close', attempt: 1 },
    ],
    removed.connection,
  )
  expect(again.effects).toEqual([])
  const dropped = run([
    ...admitted(1),
    { kind: 'answered', attempt: 1, route: 'relay' },
    { kind: 'peer_checked', attempt: 1, failure: null },
    { kind: 'closed', attempt: 1, code: 1006, route: 'relay' },
  ])
  expect(dropped.connection).toMatchObject({
    stage: 'disconnected',
    failure: { kind: 'transient' },
  })
  expect(
    run([
      ...admitted(1),
      { kind: 'handshake_failed', attempt: 1, detail: 'decrypt', route: 'relay' },
    ]).connection.stage,
  ).toBe('blocked')
  expect(
    run([
      { kind: 'connect', attempt: 1, machine: 'm1' },
      {
        kind: 'trust_checked',
        attempt: 1,
        failure: { kind: 'trust', detail: 'removed' },
        local: false,
      },
    ]).connection,
  ).toMatchObject({ stage: 'blocked', failure: { kind: 'trust' } })
  const refused = run([
    { kind: 'connect', attempt: 1, machine: 'm1' },
    { kind: 'trust_checked', attempt: 1, failure: null, local: false },
    {
      kind: 'admission',
      attempt: 1,
      event: { kind: 'refused', attempt: 1, status: 401, retryAfter: null },
    },
  ])
  expect(refused.connection).toMatchObject({
    stage: 'blocked',
    failure: { kind: 'authentication' },
  })
  expect([
    closeKind(4403),
    closeKind(4400),
    closeKind(1000),
    closeKind(4404),
    closeKind(4409),
  ]).toEqual(['trust', 'protocol', 'offline', 'offline', 'replaced'])
  expect([401, 403, 429, 503, 0, 200, 400].map((status) => statusKind(status))).toEqual([
    'authentication',
    'trust',
    'transient',
    'transient',
    'transient',
    'protocol',
    'protocol',
  ])
  expect([statusKind(404, 'ticket'), statusKind(404, 'log')]).toEqual(['offline', 'protocol'])
})

test("a new attempt closes the old one; the old one's late results change nothing", () => {
  const first = run(admitted(1)).connection
  const second = run([{ kind: 'connect', attempt: 2, machine: 'm1' }], first)
  expect(second.effects).toEqual(['close_socket', 'check_trust'])
  const late = run(
    [
      { kind: 'answered', attempt: 1, route: 'relay' },
      { kind: 'closed', attempt: 1, code: 4410, route: 'relay' },
    ],
    second.connection,
  )
  expect(late.connection).toBe(second.connection)
  expect(late.effects).toEqual([])
})

test('an answer that does not come in time ends the attempt as transient', () => {
  const waiting = run(admitted(1), DISCONNECTED, 100).connection
  expect(waiting.stage).toBe('handshaking')
  expect(connectionDue(waiting)).toBe(100 + ANSWER_MS)
  expect(stepConnection(waiting, { kind: 'due' }, 100 + ANSWER_MS - 1).connection).toBe(waiting)
  expect(stepConnection(waiting, { kind: 'due' }, 100 + ANSWER_MS).connection).toMatchObject({
    stage: 'disconnected',
    failure: { kind: 'transient', detail: 'no answer' },
  })
})

test('a ticket refused with a wait asked carries it to the end', () => {
  let connection = stepConnection(
    DISCONNECTED,
    { kind: 'connect', attempt: 1, machine: 'm' },
    0,
  ).connection
  connection = stepConnection(
    connection,
    { kind: 'trust_checked', attempt: 1, failure: null, local: false },
    0,
  ).connection
  const refused = { kind: 'refused', attempt: 1, status: 429, retryAfter: 7 } as const
  const step = stepConnection(connection, { kind: 'admission', attempt: 1, event: refused }, 0)
  expect(step.connection).toMatchObject({
    stage: 'disconnected',
    failure: { kind: 'transient', retryAfter: 7 },
  })
  expect(step.effects).toContainEqual({ kind: 'end', attempt: 1, why: 'transient' })
})

/** Every step of one attempt in order, so a close can be put after any of them. */
const STEPS: readonly ConnectionEvent[] = [
  ...admitted(1),
  { kind: 'answered', attempt: 1, route: 'relay' },
  { kind: 'peer_checked', attempt: 1, failure: null },
]

test('closed after any step: the end is said once, as a close, and nothing after it counts', () => {
  for (let at = 1; at <= STEPS.length; at += 1) {
    const before = STEPS.slice(0, at)
    const { connection, effects } = run([...before, { kind: 'close', attempt: 1 }])
    expect(effects.filter((effect) => effect.startsWith('end:'))).toEqual(['end:closed'])
    expect(effects.at(-1)).toBe('end:closed')
    expect(effects).toContain('close_socket')
    // What the closed attempt's work still brings back moves nothing.
    const late = run(STEPS.slice(at), connection)
    expect(late.connection).toEqual(connection)
    expect(late.effects).toEqual([])
    expect(connectionDue(connection)).toBeNull()
  }
})
