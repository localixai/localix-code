/**
 * What each end of a connection means (`core/failure.ts`): every close code the relay and the
 * machine give, with its reason, before the stream served and after; every answer of the relay's
 * HTTP, its own refusals and a page that stands in its place; and the page's store. A refusal in
 * the relay's or the machine's own words still stops at once (TERM-160).
 */
import { afterEach, expect, test } from 'bun:test'

import { failureOf, recordWords } from '../src/browser/failures.ts'
import { StorageError, inStores } from '../src/browser/idb.ts'
import { answered, framesOf } from '../src/browser/relay.ts'
import { RETRIES, closeKind, statusKind } from '../src/core/failure.ts'
import type { FailureKind } from '../src/core/failure.ts'
import { FrameError } from '../src/noise/frames.ts'

type Row = readonly [code: number, reason: string, opening: FailureKind, served: FailureKind]

const CLOSES: readonly Row[] = [
  [0, '', 'transient', 'transient'],
  [1000, '', 'offline', 'transient'],
  [1001, 'silent', 'transient', 'transient'],
  [1001, 'too far behind', 'transient', 'transient'],
  [1003, 'binary frames only', 'protocol', 'broken'],
  [1005, '', 'transient', 'transient'],
  [1006, '', 'transient', 'transient'],
  [1007, '', 'protocol', 'broken'],
  [1008, 'message too large', 'protocol', 'broken'],
  [1008, 'no handshake in time', 'transient', 'transient'],
  [1008, 'no acp in time', 'transient', 'transient'],
  [1009, '', 'protocol', 'broken'],
  [1011, '', 'busy', 'busy'],
  [1012, 'restarting', 'busy', 'busy'],
  [1013, 'unavailable', 'busy', 'busy'],
  [1014, '', 'busy', 'busy'],
  [4400, 'e2e_failed', 'protocol', 'broken'],
  [4400, 'protocol', 'protocol', 'broken'],
  [4400, 'key_mismatch', 'protocol', 'broken'],
  [4401, 'token', 'authentication', 'authentication'],
  [4401, 'expired', 'authentication', 'authentication'],
  [4403, 'proof', 'transient', 'transient'],
  [4403, 'untrusted', 'trust', 'trust'],
  [4403, 'unknown_key', 'trust', 'trust'],
  [4403, 'revoked', 'trust', 'trust'],
  [4403, 'split', 'trust', 'trust'],
  [4403, '', 'trust', 'trust'],
  [4404, 'offline', 'offline', 'offline'],
  [4409, 'replaced', 'replaced', 'replaced'],
  [4410, 'removed', 'trust', 'trust'],
  [4426, 'update', 'protocol', 'protocol'],
  [4429, 'limited', 'busy', 'busy'],
]

for (const [code, reason, opening, served] of CLOSES)
  test(`closed ${String(code)} ${reason}: ${opening}, on a stream that served ${served}`, () => {
    expect(closeKind({ code, reason, served: false })).toBe(opening)
    expect(closeKind({ code, reason, served: true })).toBe(served)
  })

const kinds = (named: boolean, at: 'ticket' | 'log') =>
  [0, 200, 302, 400, 401, 403, 404, 408, 413, 425, 429, 500, 503].map((status) =>
    statusKind({ status, named }, at),
  )

const own = (away: FailureKind) => [
  'transient',
  'busy',
  'busy',
  'protocol',
  'authentication',
  'trust',
  away,
  'busy',
  'protocol',
  'busy',
  'busy',
  'busy',
  'busy',
]

test('an answer in the relay’s own words is final where it says so; any other page passes', () => {
  expect(kinds(true, 'ticket') as string[]).toEqual(own('offline'))
  expect(kinds(true, 'log') as string[]).toEqual(own('protocol'))
  const another = kinds(false, 'ticket')
  expect(another.every((kind) => RETRIES[kind] || kind === 'authentication')).toBe(true)
})

const realIdb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
afterEach(() => {
  if (realIdb) Object.defineProperty(globalThis, 'indexedDB', realIdb)
  else Reflect.deleteProperty(globalThis, 'indexedDB')
})

test('a store that failed for now is tried again; none, or one that does not verify, is not', () => {
  expect(failureOf(new StorageError('open: lost')).kind).toBe('storage')
  expect(failureOf(new StorageError('no IndexedDB', true)).kind).toBe('unkept')
  expect([RETRIES.storage, RETRIES.unkept]).toEqual([true, false])
})

test('a database that does not open is opened once more, on a fresh request', async () => {
  let asked = 0
  const open = () => {
    asked += 1
    const request = Object.assign(new EventTarget(), { error: new DOMException('connection lost') })
    queueMicrotask(() => request.dispatchEvent(new Event('error')))
    return request
  }
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open } })
  const failed = await inStores(['devices'], 'readonly', async () => 1).catch(failureOf)
  expect(failed).toMatchObject({ kind: 'storage' })
  expect(asked).toBe(2)
})

const kindOf = (body: string, status: number) =>
  answered(new Response(body, { status })).then(
    () => null,
    (error: unknown) => failureOf(error).kind,
  )

test('a page of the network in the relay’s place is told apart from the relay’s refusal', async () => {
  expect(await kindOf('<html>Sign in to the Wi-Fi</html>', 403)).toBe('busy')
  expect(await kindOf('{"error":"untrusted"}', 403)).toBe('trust')
})

test('what broke is named by its step, never by words that may quote the record', () => {
  expect(recordWords('heard', 65, new FrameError('decrypt', 'x'))).toBe('record 65 heard, decrypt')
  const parse = new SyntaxError('Unexpected token SECRET in JSON')
  expect(recordWords('heard', 3, parse)).toBe('record 3 heard, SyntaxError')
})

const closing = (reason: string) => {
  const socket = new EventTarget() as unknown as WebSocket
  const frames = framesOf(socket)
  socket.dispatchEvent(Object.assign(new Event('close'), { code: 4403, reason }))
  return [frames.closed(), frames.reason()]
}

test('a socket says the reason it closed with, only when it is plain words', async () => {
  expect(closing('proof')).toEqual([4403, 'proof'])
  expect(closing('<b>{"token":1}</b>')).toEqual([4403, ''])
})
