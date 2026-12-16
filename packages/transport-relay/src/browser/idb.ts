/**
 * IndexedDB as promises, for the page's store (`store.ts`): the database opened at its version
 * with its stores made, a request's result, a transaction that settles on `complete` and rejects
 * on `abort` or `error`. A version change asked by another tab closes this connection, so the
 * other tab is never blocked by this one.
 */

const DATABASE = 'localix-link'
const VERSION = 4

/** The page's stores: the device's keys, the log's signed entries, the verified head, the
 *  machines this page paired with by a code (`paired.ts`), and the page's request to join its
 *  account while one is under way (`requests.ts`). */
const STORES = ['devices', 'entries', 'heads', 'paired', 'requests'] as const
export type StoreName = (typeof STORES)[number]

export class StorageError extends Error {
  constructor(detail: string) {
    super(`storage_error: ${detail}`)
  }
}

const failure = (error: DOMException | null, what: string) =>
  new StorageError(`${what}: ${error?.message ?? 'unknown'}`)

function upgrade(database: IDBDatabase): void {
  // Version 1 kept one record for the whole origin and was never released: it goes whole.
  // A copy: the list is live, and deleting from it while reading it would skip names.
  for (const name of Array.from(database.objectStoreNames)) {
    if (!(STORES as readonly string[]).includes(name)) database.deleteObjectStore(name)
  }
  for (const name of STORES) {
    if (!database.objectStoreNames.contains(name)) database.createObjectStore(name)
  }
}

export function openDatabase(): Promise<IDBDatabase> {
  return new Promise((done, failed) => {
    if (typeof indexedDB === 'undefined') {
      failed(new StorageError('no IndexedDB'))
      return
    }
    const asked = indexedDB.open(DATABASE, VERSION)
    asked.addEventListener('upgradeneeded', () => upgrade(asked.result))
    asked.addEventListener('blocked', () =>
      failed(new StorageError('another tab holds an older version open')),
    )
    asked.addEventListener('error', () => failed(failure(asked.error, 'open')))
    asked.addEventListener('success', () => {
      const database = asked.result
      database.addEventListener('versionchange', () => database.close())
      done(database)
    })
  })
}

export function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((done, failed) => {
    request.addEventListener('success', () => done(request.result))
    request.addEventListener('error', () => failed(failure(request.error, 'request')))
  })
}

/** A transaction over `stores`; `work` queues its requests synchronously or with only IndexedDB
 *  awaits between them, so the transaction stays alive. Its value counts only once committed. */
export async function within<T>(
  database: IDBDatabase,
  stores: readonly StoreName[],
  mode: IDBTransactionMode,
  work: (step: IDBTransaction) => Promise<T>,
): Promise<T> {
  const step = database.transaction(stores, mode)
  const settled = new Promise<void>((done, failed) => {
    step.addEventListener('complete', () => done())
    step.addEventListener('abort', () => failed(failure(step.error, 'aborted')))
    step.addEventListener('error', () => failed(failure(step.error, 'transaction')))
  })
  let value: T
  try {
    value = await work(step)
  } catch (error) {
    step.abort()
    await settled.catch(() => undefined)
    throw error
  }
  await settled
  return value
}
