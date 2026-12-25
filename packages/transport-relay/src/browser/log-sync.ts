/**
 * The page's copy of its account's log brought up to the relay's (TERM-118, the plan's 3.1 and
 * 3.2): the kept entries checked again from the genesis and held to the kept head, then the
 * relay's pages caught up after the last entry checked, and the whole candidate committed in one
 * transaction from the revision it started at. A page of another tab that wrote first is read
 * again, never taken for a fork; a conflict is kept on the head for a person to settle.
 */
import type { Crypto } from '../crypto/port.ts'
import { base64url } from '../protocol/bytes.ts'
import type { Entry } from '../trust/entry.ts'
import { parseEntry } from '../trust/entry.ts'
import type { ConflictKind } from '../trust/log.ts'
import { Conflict, Log } from '../trust/log.ts'
import { readPage } from '../trust/page.ts'
import { acceptPage, catchUp, nextAfter } from '../trust/sync.ts'
import { StorageError } from './idb.ts'
import type { Reach } from './relay.ts'
import { RelayError, logPage } from './relay.ts'
import type { Scope, Snapshot } from './store.ts'
import { commit, markConflict, snapshot } from './store.ts'

/** The most pages one catch-up reads: a whole log of 4096 entries is 16 pages. */
const MAX_PAGES = 17
/** How many times a commit lost to another tab is read and tried again. */
const MAX_RACES = 3

const KINDS: ReadonlySet<string> = new Set<ConflictKind>([
  'shorter',
  'other_log',
  'forked',
  'refused',
])

/** A kept conflict's kind: a head held two ways by a machine (`split`) is a fork of the log. */
const keptKind = (kept: string): ConflictKind =>
  KINDS.has(kept) ? (kept as ConflictKind) : 'forked'

/** The kept log, checked again entry by entry and held to the kept head. */
async function keptLog(crypto: Crypto, kept: Snapshot): Promise<Log> {
  const entries: Entry[] = []
  for (const bytes of kept.entries) {
    const entry = await parseEntry(crypto, bytes)
    if (!entry) throw new StorageError('a kept entry does not read', true)
    entries.push(entry)
  }
  const log = await Log.of(crypto, entries)
  const { head } = log
  if (head.seq !== kept.head.seq || head.head !== kept.head.head || head.log !== kept.head.log) {
    throw new StorageError('the kept entries do not end at the kept head', true)
  }
  return log
}

/** Whether the scope's kept log speaks against `noise` (base64url) as the key of `machine`: it
 *  holds that machine with another. Its entries are checked again and nobody is asked; no kept log,
 *  or no such machine in it, says nothing. A log in conflict still speaks: what was checked before
 *  the conflict stands. */
export async function keptAgainst(
  crypto: Crypto,
  scope: Scope,
  machine: string,
  noise: string,
): Promise<boolean> {
  const kept = await snapshot(scope)
  if (kept === null || kept.entries.length === 0) return false
  const held = (await keptLog(crypto, kept)).state?.devices.get(machine)
  return held !== undefined && base64url(held.record.noise) !== noise
}

async function caughtUp(crypto: Crypto, reach: Reach, from: Log): Promise<Log> {
  let catching = catchUp(from)
  for (let pages = 0; !catching.done; pages += 1) {
    if (pages >= MAX_PAGES) throw new RelayError(200, 'the log never ended')
    const page = await readPage(crypto, await logPage(reach, nextAfter(catching)))
    if (!page) throw new RelayError(200, 'not a log page')
    catching = await acceptPage(crypto, catching, page)
  }
  return catching.candidate
}

/** The scope's log as the relay has it now, checked and kept. Throws `Conflict` (kept on the
 *  head too), `RelayError` or `StorageError`. */
export async function syncLog(crypto: Crypto, reach: Reach, scope: Scope): Promise<Log> {
  for (let race = 0; race < MAX_RACES; race += 1) {
    const kept = await snapshot(scope)
    if (!kept) throw new StorageError('the scope has no keys yet', true)
    if (kept.head.conflict !== null) throw new Conflict(keptKind(kept.head.conflict))
    const accepted = await keptLog(crypto, kept)
    let candidate: Log
    try {
      candidate = await caughtUp(crypto, reach, accepted)
    } catch (error) {
      if (error instanceof Conflict) await markConflict(scope, error.kind, kept.head.revision)
      throw error
    }
    const fresh = candidate.entries.slice(accepted.entries.length).map((entry) => entry.bytes)
    if (fresh.length === 0) return candidate
    const change = {
      expected: kept.head.revision,
      generation: kept.keys.generation,
      entries: fresh,
      head: candidate.head,
    }
    if ((await commit(scope, change)) === 'committed') return candidate
  }
  throw new StorageError('other tabs kept writing the log')
}
