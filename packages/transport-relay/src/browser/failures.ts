/**
 * What an error of a page's attempt is to the connection machine (`core/failure.ts`): a log's
 * conflict, the relay's refusal by its status, a store that failed for now or for good, and
 * anything else a drop to try again after.
 */
import { ProtocolError } from '../channels/frame.ts'
import { FrameError } from '../noise/frames.ts'
import type { FailureKind } from '../core/failure.ts'
import { statusKind } from '../core/failure.ts'
import { Conflict } from '../trust/log.ts'
import { StorageError } from './idb.ts'
import { RelayError } from './relay.ts'

export function failureOf(error: unknown): { kind: FailureKind; detail: string } {
  if (error instanceof Conflict)
    return { kind: error.refused ? 'protocol' : 'trust', detail: error.message }
  if (error instanceof RelayError) return { kind: statusKind(error), detail: error.message }
  if (error instanceof StorageError)
    return { kind: error.lasting ? 'unkept' : 'storage', detail: error.message }
  return { kind: 'transient', detail: String(error) }
}

/**
 * What broke in a record, for the connection's end and the log: its number, its direction and the
 * step (`decrypt`, `inflate`, `malformed`, `protocol`, or the error's own name). The error's message stays out:
 * it may quote what the record held.
 */
export function recordWords(way: 'sent' | 'heard', number: number, error: unknown): string {
  const step =
    error instanceof FrameError
      ? error.fault
      : error instanceof ProtocolError
        ? 'protocol'
        : error instanceof Error
          ? error.name
          : 'unknown'
  return `record ${String(number)} ${way}, ${step}`
}
