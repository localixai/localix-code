/**
 * IndexedDB as promises, for the page's store (`store.ts`): a request's result, and a transaction
 * on the database, opened at its version with its stores made and closed after, that settles on
 * `complete` and rejects on `abort` or `error`. A version change asked by another tab closes this
 * connection, so the other tab is never blocked by this one.
 */

const DATABASE = 'localix-link'
const VERSION = 5

/** The page's stores: the device's keys, the log's signed entries, the verified head, the
 *  page's request to join its account while one is under way (`requests.ts`), and `paired`, which
 *  nothing reads or writes: a page paired with a machine by a code once, and the store stays so
 *  that the database of a browser that has it keeps its version. */
const STORES = ['devices', 'entries', 'heads', 'paired', 'requests'] as const
type StoreName = (typeof STORES)[number]

/** The store failed: for now, as an engine that lost its database behind a page out of sight does,
 *  or for good (`lasting`): there is none, or what it holds does not verify. */
export class StorageError extends Error {
  constructor(
    detail: string,
    readonly lasting = false,
  ) {
    super(`storage_error: ${detail}`)
  }
}

const failure = (error: DOMException | null, what: string) =>
  new StorageError(`${what}: ${error?.message ?? 'unknown'}`)

/** The first version whose keys are in the form every engine reads back (`kept-key.ts`). */
const KEPT_KEYS = 5

function upgrade(database: IDBDatabase, from: number): void {
  // Before version 5 an X25519 key was kept as the engine's own handle, which one engine reads
  // back as nothing: what those versions kept goes whole, and the device joins its account anew
  // with keys every engine can keep. A name that is no store of ours goes too (version 1 kept one
  // record for the whole origin). A copy: the list is live, and deleting while reading skips names.
  for (const name of Array.from(database.objectStoreNames)) {
    const ours = (STORES as readonly string[]).includes(name)
    if (!ours || from < KEPT_KEYS) database.deleteObjectStore(name)
  }
  for (const name of STORES) {
    if (!database.objectStoreNames.contains(name)) database.createObjectStore(name)
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((done, failed) => {
    if (typeof indexedDB === 'undefined') {
      failed(new StorageError('no IndexedDB', true))
      return
    }
    const asked = indexedDB.open(DATABASE, VERSION)
    asked.addEventListener('upgradeneeded', (event) => upgrade(asked.result, event.oldVersion))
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
async function within<T>(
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
    try {
      step.abort()
    } catch {
      // The transaction may already have aborted or committed.
    }
    await settled.catch(() => undefined)
    throw error
  }
  await settled
  return value
}

/** `work` in one transaction over `stores`, on a connection opened for it and closed after. */
export async function inStores<T>(
  stores: readonly StoreName[],
  mode: IDBTransactionMode,
  work: (step: IDBTransaction) => Promise<T>,
): Promise<T> {
  // Opened once more where the first failed: an engine that dropped its database while the page was
  // out of sight says so at the first open after, and opens it at the next.
  const database = await openDatabase().catch((error: unknown) => {
    if (error instanceof StorageError && error.lasting) throw error
    return openDatabase()
  })
  try {
    return await within(database, stores, mode, work)
  } finally {
    database.close()
  }
}
