/**
 * What goes beside the `initialize` in message 1 (localixd `docs/link.md`, "Opening: IK"): a
 * round trip less before a chat on the screen is read again (TERM-160). Message 1 has no answer of
 * the machine's behind it, so whoever carries it can say it again: only what changes no chat
 * and runs nothing may be there, by the list below, never a prompt or an answer to a question. (A
 * chat resumed again holds up its window's tools until the page resumes it, as closing the stream does.)
 */
import { utf8 } from '../protocol/bytes.ts'
import { objectOf, parsed } from '../protocol/json.ts'

/** The requests that only read. */
const READS: ReadonlySet<string> = new Set(['session/resume'])

/** The most message 1 is given to carry: half of a frame, clear of the handshake's own bytes. */
const MOST_BYTES = 32 * 1024

const reads = (text: string): boolean => {
  const method = objectOf(parsed(text))?.['method']
  return typeof method === 'string' && READS.has(method)
}

/** The first of the messages `waiting` that go with `initialize`; order is kept, so one that may
 *  not go holds back those after it. */
export function aheadOf(initialize: string, waiting: readonly string[]): readonly string[] {
  let left = MOST_BYTES - utf8(initialize).length
  const stop = waiting.findIndex((text) => {
    left -= utf8(text).length
    return left < 0 || !reads(text)
  })
  return waiting.slice(0, stop === -1 ? waiting.length : stop)
}
