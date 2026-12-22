/**
 * What an error of a page's attempt is to the connection machine (`core/failure.ts`): a log's
 * conflict, the relay's refusal by its status, a store that does not read, and anything else a
 * drop to try again after.
 */
import type { FailureKind } from '../core/failure.ts'
import { statusKind } from '../core/failure.ts'
import { Conflict } from '../trust/log.ts'
import { StorageError } from './idb.ts'
import { RelayError } from './relay.ts'

export function failureOf(error: unknown): { kind: FailureKind; detail: string } {
  if (error instanceof Conflict)
    return { kind: error.refused ? 'protocol' : 'trust', detail: error.message }
  if (error instanceof RelayError) return { kind: statusKind(error.status), detail: error.message }
  if (error instanceof StorageError) return { kind: 'storage', detail: error.message }
  return { kind: 'transient', detail: String(error) }
}
