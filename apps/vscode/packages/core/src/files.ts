/**
 * The host's answers about files: a `file` (a read's text) handed to what it was read for, by
 * the entry for that kind of read, and a `written` (an undo's write) to the undo.
 */
import { reviewRead } from './changes.ts'
import { showDiff } from './diff.ts'
import type { FileRead } from './state.ts'
import { without } from './state.ts'
import type { Tx } from './tx.ts'
import { log } from './tx.ts'
import { undoRead } from './undo.ts'

export { onWritten } from './undo.ts'

type Reads = {
  readonly [K in FileRead['kind']]: (
    tx: Tx,
    read: Extract<FileRead, { kind: K }>,
    text: string | null,
  ) => void
}

const READS: Reads = {
  diff: (tx, read, text) => showDiff(tx, read, text),
  undo: (tx, read, text) => undoRead(tx, read, text),
  review: (tx, read, text) => reviewRead(tx, read.review, read.index, text),
}

export function onFile(tx: Tx, request: number, text: string | null): void {
  const read = tx.state.reads[request]
  if (!read) return log(tx, 'debug', `a file answer to no read (${request})`)
  tx.state = { ...tx.state, reads: without(tx.state.reads, request) }
  const handle = READS[read.kind] as (tx: Tx, read: FileRead, text: string | null) => void
  handle(tx, read, text)
}
