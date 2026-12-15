/** The `IK` payloads (`trust/payload.ts`) in the daemon's form, and only that form. */
import { expect, test } from 'bun:test'

import { utf8 } from '../src/protocol/bytes.ts'
import { NO_HEAD } from '../src/trust/log.ts'
import { opening, readAnswer } from '../src/trust/payload.ts'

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
