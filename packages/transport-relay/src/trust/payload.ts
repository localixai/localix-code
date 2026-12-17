/**
 * What a page and a machine tell each other in the `IK` handshake between them (localixd
 * `docs/link.md`, "Opening: IK"; `crates/trust/src/payload.rs`): where each one's copy of the log
 * stands, so one behind catches up from the relay and two shown different logs are seen. The
 * first message carries `{"trust":{"logId","seq","head"},"acp":<initialize>}`, the answer
 * `{"trust":{…}}`; a log with no entry says `{"seq":0}` alone. Reading is strict.
 */
import { utf8 } from '../protocol/bytes.ts'
import type { Fields } from '../protocol/json.ts'
import { objectOf, parsed, wholeOf } from '../protocol/json.ts'
import type { Head } from './log.ts'
import { NO_HEAD } from './log.ts'

const MAX_PAYLOAD_BYTES = 60 * 1024

const headJson = (head: Head) =>
  head.log === null ? { seq: 0 } : { logId: head.log, seq: Number(head.seq), head: head.head }

const isHex = (value: unknown, bytes: number): value is string =>
  typeof value === 'string' && value.length === bytes * 2 && /^[0-9a-f]*$/.test(value)

function readHead(fields: Fields | null): Head | null {
  const seq = wholeOf(fields?.['seq'])
  if (!fields || seq === null) return null
  const keys = Object.keys(fields).length
  if (seq === 0 && keys === 1) return NO_HEAD
  const [log, head] = [fields['logId'], fields['head']]
  return seq > 0 && keys === 3 && isHex(log, 16) && isHex(head, 32)
    ? { log, seq: BigInt(seq), head }
    : null
}

/** Message 1's payload: the page's head and its `initialize`, whose JSON text must be one object. */
export function opening(head: Head, initialize: string): Uint8Array {
  const acp = objectOf(parsed(initialize))
  if (!acp) throw new Error('the initialize is not a JSON object')
  return utf8(JSON.stringify({ trust: headJson(head), acp }))
}

/** The machine's head from message 2's payload, or null when it is not exactly one. */
export function readAnswer(payload: Uint8Array): Head | null {
  if (payload.length > MAX_PAYLOAD_BYTES) return null
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(payload)
  } catch {
    return null
  }
  const fields = objectOf(parsed(text))
  if (!fields || Object.keys(fields).length !== 1) return null
  return readHead(objectOf(fields['trust']))
}

/** How a device opens to a machine that admits by the account (TERM-150), and reads its answer. */
export interface ByAccount {
  readonly first: Uint8Array
  /** The machine's head from message 2's payload (none said: `NO_HEAD`), or null when it is not
   *  the answer this opening asks for. */
  readonly answer: (payload: Uint8Array) => Head | null
}

/**
 * The opening to a machine that admits every device of its account (localixd `docs/link.md`,
 * "Opening: IK"): a device its log holds (`head`, where this device's copy stands) opens as every
 * device of the log does, the machine reading its head; one the log does not hold (`null`) opens
 * alone, its `initialize` as it is, the way a device of the machine's own does, and message 2
 * carries nothing.
 */
export function byAccount(head: Head | null, initialize: string): ByAccount {
  if (head !== null) return { first: opening(head, initialize), answer: readAnswer }
  if (!objectOf(parsed(initialize))) throw new Error('the initialize is not a JSON object')
  return {
    first: utf8(initialize),
    answer: (payload) => (payload.length === 0 ? NO_HEAD : null),
  }
}
