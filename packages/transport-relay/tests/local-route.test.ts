/**
 * The connection machine's way to this machine's own port (`core/connection.ts`; localixd
 * `docs/link.md`, "The same stream on this machine"): with a local address to try, an attempt
 * opens it first and runs `IK` over it with no admission; a port that does not open in time, a
 * handshake closed there (another machine's key, `4400 key_mismatch`) or one that fails goes
 * through the relay in the same attempt, its admission started afresh, and the local socket's
 * late results change nothing once the attempt left it.
 */
import { expect, test } from 'bun:test'

import {
  ANSWER_MS,
  DISCONNECTED,
  LOCAL_MS,
  connectionDue,
  stepConnection,
} from '../src/core/connection.ts'
import type { Connection, ConnectionEvent } from '../src/core/connection.ts'

function run(events: readonly ConnectionEvent[], from: Connection = DISCONNECTED, now = 0) {
  let connection = from
  const effects: string[] = []
  for (const event of events) {
    const next = stepConnection(connection, event, now)
    connection = next.connection
    effects.push(
      ...next.effects.map((effect) =>
        effect.kind === 'admission' ? `admission.${effect.effect.kind}` : effect.kind,
      ),
    )
  }
  return { connection, effects }
}

const reaching: ConnectionEvent[] = [
  { kind: 'connect', attempt: 1, machine: 'm1' },
  { kind: 'trust_checked', attempt: 1, failure: null, local: true },
]

test('a machine on this computer is reached on its own port, with no admission', () => {
  const { connection, effects } = run([
    ...reaching,
    { kind: 'local_opened', attempt: 1 },
    { kind: 'answered', attempt: 1, route: 'local' },
    { kind: 'peer_checked', attempt: 1, failure: null },
  ])
  expect(connection).toMatchObject({ stage: 'connected', route: 'local' })
  expect(effects).toEqual(['check_trust', 'open_local', 'begin_ik', 'check_peer', 'deliver'])
})

test('a port that does not open goes through the relay in the same attempt', () => {
  const { connection, effects } = run([...reaching, { kind: 'local_failed', attempt: 1 }])
  expect(connection).toMatchObject({ stage: 'admitting', route: 'relay', attempt: 1 })
  expect(effects).toEqual(['check_trust', 'open_local', 'close_local', 'admission.ask_ticket'])
})

test('another machine on the port closes the handshake, and the relay is tried', () => {
  const { connection, effects } = run([
    ...reaching,
    { kind: 'local_opened', attempt: 1 },
    { kind: 'closed', attempt: 1, code: 4400, reason: '', route: 'local' },
  ])
  expect(connection).toMatchObject({ stage: 'admitting', route: 'relay', failure: null })
  expect(connection.endSaid).toBe(false)
  expect(effects.slice(-2)).toEqual(['close_local', 'admission.ask_ticket'])
})

test('a handshake that fails on the port goes through the relay too', () => {
  const { connection } = run([
    ...reaching,
    { kind: 'local_opened', attempt: 1 },
    { kind: 'handshake_failed', attempt: 1, detail: 'a text answer', route: 'local' },
  ])
  expect(connection).toMatchObject({ stage: 'admitting', route: 'relay' })
})

test('the port has its own short deadline, then the relay', () => {
  const at = run(reaching, DISCONNECTED, 100).connection
  expect(connectionDue(at)).toBe(100 + LOCAL_MS)
  expect(stepConnection(at, { kind: 'due' }, 100 + LOCAL_MS - 1).connection).toBe(at)
  const late = stepConnection(at, { kind: 'due' }, 100 + LOCAL_MS).connection
  expect(late).toMatchObject({ stage: 'admitting', route: 'relay' })
})

test('a silent machine on the port is left for the relay once its answer is late', () => {
  const opened = run([...reaching, { kind: 'local_opened', attempt: 1 }], DISCONNECTED, 100)
  expect(connectionDue(opened.connection)).toBe(100 + ANSWER_MS)
  const late = stepConnection(opened.connection, { kind: 'due' }, 100 + ANSWER_MS).connection
  expect(late).toMatchObject({ stage: 'admitting', route: 'relay' })
})

test('the local socket closing after the attempt left it changes nothing', () => {
  const relayed = run([...reaching, { kind: 'local_failed', attempt: 1 }]).connection
  for (const late of [
    { kind: 'closed', attempt: 1, code: 1006, reason: '', route: 'local' },
    { kind: 'answered', attempt: 1, route: 'local' },
    { kind: 'handshake_failed', attempt: 1, detail: 'gone', route: 'local' },
    { kind: 'local_opened', attempt: 1 },
  ] satisfies ConnectionEvent[]) {
    expect(stepConnection(relayed, late, 0).connection).toBe(relayed)
  }
})

test('with no local address the relay is the only way, as before', () => {
  const { connection, effects } = run([
    { kind: 'connect', attempt: 1, machine: 'm1' },
    { kind: 'trust_checked', attempt: 1, failure: null, local: false },
  ])
  expect(connection).toMatchObject({ stage: 'admitting', route: 'relay' })
  expect(effects).toEqual(['check_trust', 'admission.ask_ticket'])
})

test('a machine that refuses the page on its own port is a refusal, not a reason to retry', () => {
  const { connection } = run([
    ...reaching,
    { kind: 'local_opened', attempt: 1 },
    { kind: 'answered', attempt: 1, route: 'local' },
    { kind: 'closed', attempt: 1, code: 4403, reason: '', route: 'local' },
  ])
  expect(connection.stage).toBe('blocked')
  expect(connection.endSaid).toBe(true)
})
