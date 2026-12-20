/**
 * What a page and a machine tell each other in the `IK` handshake between them (localixd
 * `docs/link.md`, "Opening: IK"; `docs/channels.md`, "The handshake"; `crates/trust/src/payload.rs`):
 * where each one's copy of the log stands, so one behind catches up from the relay and two shown
 * different logs are seen. The page's `acp` channel opens with `{"trust":{"logId","seq","head"}}`
 * as its params, and the machine accepts it with its own; a log with no entry says `{"seq":0}`
 * alone. Reading is strict.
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

/** The `acp` channel's params when the page opens it: where the page's log stands. */
export function trustParams(head: Head): Uint8Array {
  return utf8(JSON.stringify({ trust: headJson(head) }))
}

/** The machine's head from the params it accepted the channel with, or null when it is not
 *  exactly one. */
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

/** How a device opens its `acp` channel to a machine, and reads the params it is accepted with. */
export interface Opening {
  readonly params: Uint8Array
  /** The machine's head from its params (none said: `NO_HEAD`), or null when they are not the
   *  answer this opening asks for. */
  readonly answer: (params: Uint8Array) => Head | null
}

/** By the log: the page's head said, the machine's read back. */
export function byLog(head: Head): Opening {
  return { params: trustParams(head), answer: readAnswer }
}

/**
 * The opening to a machine that admits every device of its account (localixd `docs/link.md`,
 * "Opening: IK"): a device its log holds (`head`, where this device's copy stands) opens as every
 * device of the log does; one the log does not hold (`null`) opens with no params, the way a
 * device of the machine's own does, and is accepted with none.
 */
export function byAccount(head: Head | null): Opening {
  if (head !== null) return byLog(head)
  return {
    params: new Uint8Array(0),
    answer: (params) => (params.length === 0 ? NO_HEAD : null),
  }
}
