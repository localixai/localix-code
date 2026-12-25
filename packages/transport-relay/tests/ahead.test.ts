/**
 * What goes beside `initialize` in message 1 (`browser/ahead.ts`): a chat read again, in order and
 * within the message's bound; never what acts, nor anything after it. And that the machine reads
 * both as two messages of the channel.
 */
import { expect, test } from 'bun:test'

import { aheadOf } from '../src/browser/ahead.ts'

const INIT = '{"jsonrpc":"2.0","id":0,"method":"initialize"}'
const ask = (method: string, more = ''): string =>
  JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { more } })

test('a chat read again goes with the greeting', () => {
  const both = [ask('session/resume', 'a'), ask('session/resume', 'b')]
  expect(aheadOf(INIT, both)).toEqual(both)
  expect(aheadOf(INIT, [])).toEqual([])
})

test('what acts waits for the machine, and so does all that was said after it', () => {
  const read = ask('session/resume')
  const answer = '{"jsonrpc":"2.0","id":7,"result":{"outcome":{}}}'
  for (const acts of [ask('session/prompt'), ask('session/cancel'), answer, 'no json'])
    expect(aheadOf(INIT, [read, acts, read])).toEqual([read])
})

test('what does not fit message 1 goes after it', () => {
  const read = ask('session/resume')
  const long = ask('session/resume', 'x'.repeat(33 * 1024))
  expect(aheadOf(INIT, [read, long])).toEqual([read])
  expect(aheadOf('x'.repeat(33 * 1024), [read])).toEqual([])
})
