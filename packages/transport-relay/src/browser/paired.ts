/**
 * The machine this page paired with by a code on its own computer (localixd `docs/link.md`,
 * "Pairing: XXpsk3", "The same stream on this machine"): the address of the daemon's loopback
 * port and the static key its message 2 carried, pinned for every later `IK`; and the page's own
 * keys for it, kept as an account's are (`store.ts`) under a scope of their own, so a paired
 * computer and an account's machines never share a key. One pairing per address. Nothing secret
 * beside the keys is kept: never the code.
 */
import type { Crypto } from '../crypto/port.ts'
import { openDatabase, result, within } from './idb.ts'
import type { DeviceKeys, Scope } from './store.ts'
import { deviceKeys } from './store.ts'

/** A daemon of this computer the page paired with. */
export interface Paired {
  /** Its loopback port's `/v1/local`, `ws://127.0.0.1:<port>/v1/local`. */
  readonly address: string
  /** Its static Noise key, from the pairing. */
  readonly machine: Uint8Array
}

/** The scope a paired computer's device keys are kept under: no account, its address alone. */
const scopeOf = (address: string): Scope => ['this-computer', '', address, '']

/** The page's keys for the daemon at `address`: those kept, or fresh ones. */
export const pairedKeys = (crypto: Crypto, address: string): Promise<DeviceKeys> =>
  deviceKeys(crypto, scopeOf(address))

/** Keeps `machine`'s key as the one the daemon at `address` is opened to from now on. */
export async function pin(paired: Paired): Promise<void> {
  const database = await openDatabase()
  try {
    await within(database, ['paired'], 'readwrite', async (step) => {
      step.objectStore('paired').put(paired, paired.address)
    })
  } finally {
    database.close()
  }
}

/** The pairings this page holds, by address. */
export async function pairings(): Promise<readonly Paired[]> {
  const database = await openDatabase()
  try {
    return await within(database, ['paired'], 'readonly', (step) =>
      result(step.objectStore('paired').getAll() as IDBRequest<Paired[]>),
    )
  } finally {
    database.close()
  }
}

/** Forgets the pairing with the daemon at `address`; its keys go with it. */
export async function unpin(address: string): Promise<void> {
  const database = await openDatabase()
  try {
    await within(database, ['paired', 'devices', 'heads'], 'readwrite', async (step) => {
      step.objectStore('paired').delete(address)
      step.objectStore('devices').delete([...scopeOf(address)])
      step.objectStore('heads').delete([...scopeOf(address)])
    })
  } finally {
    database.close()
  }
}
