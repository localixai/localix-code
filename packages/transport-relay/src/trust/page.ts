/**
 * The account's trust log as the relay serves it (localixd `docs/link.md`, "The trust log"):
 * `GET /v1/log?after=<seq>` answers `{"logId","seq","head","entries":[…],"more"}`, at most 256
 * entries as base64url, or `{"seq":0,"entries":[]}` while the account has no log. Reading is
 * strict: anything else is null, a relay that did not answer. What the page says is never
 * believed on its own: the entries are checked by `Log.sync` against the head the page names.
 */
import type { Crypto } from '../crypto/port.ts'
import { unbase64url } from '../protocol/bytes.ts'
import type { Fields } from '../protocol/json.ts'
import { objectOf, parsed, wholeOf } from '../protocol/json.ts'
import type { Entry } from './entry.ts'
import { parseEntry } from './entry.ts'
import type { Head } from './log.ts'
import { NO_HEAD } from './log.ts'

const PAGE_ENTRIES = 256
const KNOWN = new Set(['logId', 'seq', 'head', 'entries', 'more'])

export interface Page {
  readonly head: Head
  readonly entries: readonly Entry[]
  readonly more: boolean
}

const isHex = (value: unknown, bytes: number): value is string =>
  typeof value === 'string' && value.length === bytes * 2 && /^[0-9a-f]*$/.test(value)

async function entriesOf(crypto: Crypto, listed: unknown): Promise<Entry[] | null> {
  if (!Array.isArray(listed) || listed.length > PAGE_ENTRIES) return null
  const entries: Entry[] = []
  for (const one of listed) {
    const bytes = typeof one === 'string' ? unbase64url(one) : null
    const entry = bytes && (await parseEntry(crypto, bytes))
    if (!entry) return null
    entries.push(entry)
  }
  return entries
}

/** The head a page names: none while the account has no log, else its id, `seq` and hash. */
function headOf(fields: Fields, seq: number, empty: boolean): Head | null {
  const [logId, head] = [fields['logId'], fields['head']]
  if (logId === undefined) return seq === 0 && empty ? NO_HEAD : null
  return isHex(logId, 16) && isHex(head, 32) ? { log: logId, seq: BigInt(seq), head } : null
}

export async function readPage(crypto: Crypto, text: string): Promise<Page | null> {
  const fields = objectOf(parsed(text))
  if (!fields || !Object.keys(fields).every((key) => KNOWN.has(key))) return null
  const seq = wholeOf(fields['seq'])
  const more = fields['more'] ?? false
  if (seq === null || typeof more !== 'boolean') return null
  const entries = await entriesOf(crypto, fields['entries'])
  if (entries === null) return null
  const head = headOf(fields, seq, entries.length === 0 && !more)
  return head && { head, entries, more }
}
