/**
 * The page's device and its copy of the trust log, per account (TERM-118, the plan's 3.2): one
 * scope is the issuer, the account (`sub`), the relay's address and the client; the origin is the
 * browser's own wall. Per scope: the device's two key pairs, their private halves not
 * extractable (`devices`: the signing key as the engine's handle, the agreement key in its kept
 * form, `kept-key.ts`, as one engine reads an X25519 handle back as nothing); the log's signed
 * entries as they came, by `seq` (`entries`); the
 * verified head with a revision (`heads`). Nothing secret beside the keys is kept: no token, no
 * ticket, no code. Every check happens before a transaction: a transaction only compares the
 * revision it expects and writes, so two tabs never both win and nothing half-written is read.
 */
import type { AgreementKey, Crypto, SigningKey } from '../crypto/port.ts'
import type { Head } from '../trust/log.ts'
import { StorageError, openDatabase, result, within } from './idb.ts'
import type { KeptAgreement } from './kept-key.ts'
import { keptOf, takenAgreement } from './kept-key.ts'

/** Whose device and log: `[issuer, subject, relay, client]`. */
export type Scope = readonly [string, string, string, string]

export interface DeviceKeys {
  readonly signing: SigningKey
  readonly agreement: AgreementKey
  /** Which keys these are: a head written under other keys is not theirs. */
  readonly generation: number
}

/** The device's keys as the store holds them: the agreement key in its kept form. */
interface StoredKeys {
  readonly signing: SigningKey
  readonly agreement: KeptAgreement
  readonly generation: number
}

/** The keys as the page uses them, from what the store holds (outside any transaction: the
 *  engine's cryptography is not IndexedDB's, and a transaction ends when it waits on it). */
const taken = async (stored: StoredKeys): Promise<DeviceKeys> => ({
  signing: stored.signing,
  agreement: await takenAgreement(stored.agreement),
  generation: stored.generation,
})

/** The verified head as kept: `revision` counts every commit, so a stale writer is seen. */
export interface KeptHead extends Head {
  readonly revision: number
  readonly generation: number
  /** Why the log stopped, kept until a person settles it. */
  readonly conflict: string | null
}

/** What one scope holds, read in one snapshot. */
export interface Snapshot {
  readonly keys: DeviceKeys
  readonly head: KeptHead
  /** Each entry's bytes as the relay served them, from `seq` 1. */
  readonly entries: readonly Uint8Array[]
}

const MAX_ENTRIES = 4096
const EMPTY = { log: null, seq: 0n, head: '0'.repeat(64), conflict: null }

const entryRange = (scope: Scope) => IDBKeyRange.bound([...scope, 1], [...scope, MAX_ENTRIES])

/**
 * The scope's keys: those kept, or fresh ones. The keys are made before the transaction (WebCrypto
 * is not IndexedDB, and a transaction ends when it waits on anything else); inside it the scope is
 * read again, so of two tabs the first to write wins and the other takes its keys.
 */
export async function deviceKeys(crypto: Crypto, scope: Scope): Promise<DeviceKeys> {
  const database = await openDatabase()
  try {
    const kept = await within(database, ['devices'], 'readonly', (step) =>
      result(step.objectStore('devices').get([...scope]) as IDBRequest<StoredKeys | undefined>),
    )
    if (kept) return await taken(kept)
    const fresh: StoredKeys = {
      signing: await crypto.signingKey(),
      agreement: keptOf(await crypto.agreementKey()),
      generation: 1,
    }
    const stored = await within(database, ['devices', 'heads'], 'readwrite', async (step) => {
      const devices = step.objectStore('devices')
      const won = (await result(devices.get([...scope]))) as StoredKeys | undefined
      if (won) return won
      devices.put(fresh, [...scope])
      step
        .objectStore('heads')
        .put({ ...EMPTY, revision: 0, generation: fresh.generation }, [...scope])
      return fresh
    })
    return await taken(stored)
  } finally {
    database.close()
  }
}

/** The scope's keys, head and entries in one read, or null when the scope has no keys yet. */
export async function snapshot(scope: Scope): Promise<Snapshot | null> {
  const database = await openDatabase()
  try {
    const read = await within(
      database,
      ['devices', 'entries', 'heads'],
      'readonly',
      async (step) => {
        const keys = (await result(step.objectStore('devices').get([...scope]))) as
          | StoredKeys
          | undefined
        const head = (await result(step.objectStore('heads').get([...scope]))) as
          | KeptHead
          | undefined
        const entries = (await result(
          step.objectStore('entries').getAll(entryRange(scope)),
        )) as Uint8Array[]
        if (!keys && !head && entries.length === 0) return null
        if (!keys || !head) throw new StorageError('the keys or the head of a scope are missing')
        return { keys, head, entries }
      },
    )
    return read === null ? null : { ...read, keys: await taken(read.keys) }
  } finally {
    database.close()
  }
}

/** What a verified sync adds: its new entries' bytes in order after the kept head, and the new
 *  head. `expected` is the revision the sync started from. */
export interface Commit {
  readonly expected: number
  readonly generation: number
  readonly entries: readonly Uint8Array[]
  readonly head: Head
}

/**
 * The commit written, or `stale` when another tab wrote first: the caller reads again and checks
 * the newer head, and never calls its own lost race a fork. One transaction over the entries and
 * the head; the keys are not touched.
 */
export async function commit(scope: Scope, change: Commit): Promise<'committed' | 'stale'> {
  const database = await openDatabase()
  try {
    return await within(database, ['entries', 'heads'], 'readwrite', async (step) => {
      const heads = step.objectStore('heads')
      const kept = (await result(heads.get([...scope]))) as KeptHead | undefined
      if (!kept || kept.revision !== change.expected || kept.generation !== change.generation)
        return 'stale'
      const first = Number(kept.seq) + 1
      if (Number(change.head.seq) !== first - 1 + change.entries.length) {
        throw new StorageError('the new entries do not end at the new head')
      }
      const entries = step.objectStore('entries')
      change.entries.forEach((bytes, at) => entries.put(bytes, [...scope, first + at]))
      heads.put(
        {
          ...change.head,
          revision: kept.revision + 1,
          generation: kept.generation,
          conflict: null,
        },
        [...scope],
      )
      return 'committed'
    })
  } finally {
    database.close()
  }
}

/** The log stopped for `reason` (a fork, a shorter history, another log): kept on the head so
 *  no tab connects again until a person settles it. */
export async function markConflict(scope: Scope, reason: string, expected?: number): Promise<void> {
  const database = await openDatabase()
  try {
    await within(database, ['heads'], 'readwrite', async (step) => {
      const heads = step.objectStore('heads')
      const kept = (await result(heads.get([...scope]))) as KeptHead | undefined
      if (!kept) return
      if (expected !== undefined && kept.revision !== expected) return
      heads.put({ ...kept, revision: kept.revision + 1, conflict: reason }, [...scope])
    })
  } finally {
    database.close()
  }
}

/**
 * Forgets the scope's copy of the log (its entries, its head and any conflict kept on it) and
 * keeps its keys: the next sync reads the relay's log from its first entry, as a browser new to
 * the account does. A person's own act, when the kept copy and the account's log no longer agree
 * (the account's devices were reset); the device is a member again only if the log read anew
 * holds its keys, else it asks to join and a device of the account lets it in by the code.
 */
export async function forgetLog(scope: Scope): Promise<void> {
  const database = await openDatabase()
  try {
    await within(database, ['devices', 'entries', 'heads'], 'readwrite', async (step) => {
      const keys = (await result(step.objectStore('devices').get([...scope]))) as
        | StoredKeys
        | undefined
      if (!keys) return
      step.objectStore('entries').delete(entryRange(scope))
      const heads = step.objectStore('heads')
      const kept = (await result(heads.get([...scope]))) as KeptHead | undefined
      heads.put({ ...EMPTY, revision: (kept?.revision ?? 0) + 1, generation: keys.generation }, [
        ...scope,
      ])
    })
  } finally {
    database.close()
  }
}
