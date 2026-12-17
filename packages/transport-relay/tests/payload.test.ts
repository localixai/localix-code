/** The `IK` payloads (`trust/payload.ts`) in the daemon's form, and only that form. */
import { expect, test } from 'bun:test'

import { utf8 } from '../src/protocol/bytes.ts'
import { NO_HEAD } from '../src/trust/log.ts'
import { byAccount, opening, readAnswer } from '../src/trust/payload.ts'

const head = { log: '0a'.repeat(16), seq: 4n, head: '07'.repeat(32) }

test("a head and an initialize go out in the daemon's form; an answer comes back", () => {
  const text = new TextDecoder().decode(
    opening(head, '{"jsonrpc":"2.0","id":0,"method":"initialize"}'),
  )
  expect(JSON.parse(text)).toEqual({
    trust: { logId: head.log, seq: 4, head: head.head },
    acp: { jsonrpc: '2.0', id: 0, method: 'initialize' },
  })
  expect(
    readAnswer(utf8(JSON.stringify({ trust: { logId: head.log, seq: 4, head: head.head } }))),
  ).toEqual(head)
  expect(readAnswer(utf8('{"trust":{"seq":0}}'))).toEqual(NO_HEAD)
})

test('anything else is refused', () => {
  for (const bad of [
    '',
    '{}',
    '{"trust":{"seq":1}}',
    '{"trust":{"seq":0},"x":1}',
    '{"trust":{"seq":0,"head":"00"}}',
  ]) {
    expect(readAnswer(utf8(bad))).toBeNull()
  }
  expect(() => opening(head, '[1]')).toThrow()
})

test('to a machine that admits by the account, a device its log does not hold opens alone', () => {
  const initialize = '{"jsonrpc":"2.0","id":0,"method":"initialize"}'
  const alone = byAccount(null, initialize)
  // The `initialize` as it is, the way a device of the machine's own opens, answered by nothing.
  expect(new TextDecoder().decode(alone.first)).toBe(initialize)
  expect(alone.answer(new Uint8Array())).toEqual(NO_HEAD)
  expect(alone.answer(utf8('{"trust":{"seq":0}}'))).toBeNull()
  expect(() => byAccount(null, '[]')).toThrow()
})

test('to a machine that admits by the account, a device its log holds opens with its head', () => {
  const initialize = '{"jsonrpc":"2.0","id":0,"method":"initialize"}'
  const held = byAccount(head, initialize)
  expect(held.first).toEqual(opening(head, initialize))
  expect(held.answer(utf8('{"trust":{"seq":0}}'))).toEqual(NO_HEAD)
  expect(held.answer(new Uint8Array())).toBeNull()
})
