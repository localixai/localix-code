/**
 * The page's request to join its account, kept beside its device's keys while it is under way
 * (the relay's `docs/RELAY.md`, "Enrollment": a request is kept, not carried by a socket), so a
 * reload or a dropped socket asks again with the identical `req`: its id, the name it went out
 * under, the requester's ephemeral X25519 key (in its kept form, `kept-key.ts`: its private half
 * wrapped, never in the clear), and, once an approver took it, that `acc`, written before the
 * page reveals anything. It is deleted when the request ends and read as none once its deadline
 * passed; a request kept for other device keys (`generation`) is none too. One per scope.
 */
import type { AgreementKey } from '../crypto/port.ts'
import type { Accepted } from '../trust/newcomer.ts'
import { openDatabase, result, within } from './idb.ts'
import type { KeptAgreement } from './kept-key.ts'
import { keptOf, takenAgreement } from './kept-key.ts'
import type { Scope } from './store.ts'

export interface KeptRequest {
  readonly rid: Uint8Array
  readonly name: string
  readonly ephemeral: AgreementKey
  /** The device keys' generation it was asked with. */
  readonly generation: number
  /** The approver's `acc` it took; null before one did. */
  readonly accepted: Accepted | null
  /** When it ends at the latest, on the wall clock (epoch ms). */
  readonly until: number
}

/** Where a request is kept: IndexedDB in a page (`keptRequests`), a map in a test. */
export interface Requests {
  /** The scope's request, or null when none is kept, its deadline passed, or its keys are gone. */
  readonly read: (scope: Scope, generation: number, now: number) => Promise<KeptRequest | null>
  readonly write: (scope: Scope, request: KeptRequest) => Promise<void>
  readonly forget: (scope: Scope) => Promise<void>
}

/** Whether a kept request can still be asked again. */
export const live = (kept: KeptRequest, generation: number, now: number): boolean =>
  kept.generation === generation && kept.until > now

/** A request as the store holds it: its key in the kept form. */
type StoredRequest = Omit<KeptRequest, 'ephemeral'> & { readonly ephemeral: KeptAgreement }

async function inStore<T>(
  mode: IDBTransactionMode,
  work: (requests: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const database = await openDatabase()
  try {
    return await within(database, ['requests'], mode, (step) => work(step.objectStore('requests')))
  } finally {
    database.close()
  }
}

export const keptRequests: Requests = {
  read: async (scope, generation, now) => {
    const stored = await inStore('readonly', (requests) =>
      result(requests.get([...scope]) as IDBRequest<StoredRequest | undefined>),
    )
    if (stored === undefined) return null
    // The key is taken back outside the transaction, which ends when it waits on anything else.
    const kept = { ...stored, ephemeral: await takenAgreement(stored.ephemeral) }
    if (live(kept, generation, now)) return kept
    await keptRequests.forget(scope)
    return null
  },
  write: (scope, request) => {
    const stored: StoredRequest = { ...request, ephemeral: keptOf(request.ephemeral) }
    return inStore('readwrite', async (requests) => {
      await result(requests.put(stored, [...scope]))
    })
  },
  forget: (scope) =>
    inStore('readwrite', async (requests) => {
      await result(requests.delete([...scope]))
    }),
}
