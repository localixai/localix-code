/** The `IK` payloads (`trust/payload.ts`) in the daemon's form, and only that form. */
import { expect, test } from 'bun:test'

import { utf8 } from '../src/protocol/bytes.ts'
import { NO_HEAD } from '../src/trust/log.ts'
import { byAccount, readAnswer, trustParams } from '../src/trust/payload.ts'

const head = { log: '0a'.repeat(16), seq: 4n, head: '07'.repeat(32) }

test("a head goes out in the daemon's form as the channel's params; an answer comes back", () => {
  const text = new TextDecoder().decode(trustParams(head))
  expect(JSON.parse(text)).toEqual({ trust: { logId: head.log, seq: 4, head: head.head } })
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
})

test('to a machine that admits by the account, a device its log does not hold opens alone', () => {
  const alone = byAccount(null)
  // No params, the way a device of the machine's own opens, and accepted with none.
  expect(alone.params.length).toBe(0)
  expect(alone.answer(new Uint8Array())).toEqual(NO_HEAD)
  expect(alone.answer(utf8('{"trust":{"seq":0}}'))).toBeNull()
})

test('to a machine that admits by the account, a device its log holds opens with its head', () => {
  const held = byAccount(head)
  expect(held.params).toEqual(trustParams(head))
  expect(held.answer(utf8('{"trust":{"seq":0}}'))).toEqual(NO_HEAD)
  expect(held.answer(new Uint8Array())).toBeNull()
})
