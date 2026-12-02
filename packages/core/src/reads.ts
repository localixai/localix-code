/**
 * Files the core asks the host to read: each `read` gets the next number, and what it was read
 * for is kept by that number until its `file` answer comes back (`files.ts`).
 */
import type { FileRead } from './state.ts'
import type { Tx } from './tx.ts'
import { effect } from './tx.ts'

/** The next number of the core's own (a read's, a write's, a review's). */
export function nextSeq(tx: Tx): number {
  const seq = tx.state.seq
  tx.state = { ...tx.state, seq: seq + 1 }
  return seq
}

export function readFile(tx: Tx, path: string, read: FileRead): void {
  const request = nextSeq(tx)
  tx.state = { ...tx.state, reads: { ...tx.state.reads, [request]: read } }
  effect(tx, { kind: 'read', request, path })
}
