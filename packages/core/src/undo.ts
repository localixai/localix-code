/**
 * Putting a file back as it was before some tools changed it (one tool's change, or a turn's).
 * The file is read as it is now, the tools' patches to it are undone last-first, and the host
 * writes the result as one edit the person can undo, only while the file still reads what was
 * read. A patch that no longer applies, or a file changed again before the write, leaves the file
 * alone and says so in the session; put back, each call it undid says so (`ToolItem.undone`). Only changes to a file's text can be put back for now: a
 * file a tool created, deleted, moved or copied cannot.
 */
import type { CoreIntent } from '@localix-code/contracts'
import type { PatchOp } from '@localix-code/patch'

import { notice } from './errors.ts'
import { readFile } from './reads.ts'
import type { FileChange, FileRead } from './state.ts'
import { without } from './state.ts'
import { stepsOf, toolTitle, undone } from './steps.ts'
import type { Tx } from './tx.ts'
import { effect, findTool, log, nextSeq, put } from './tx.ts'
import { baseName } from './uris.ts'

/** Why a change of this kind cannot be put back; null for one that can. */
const REFUSED: { readonly [K in PatchOp]: string | null } = {
  modify: null,
  add: 'Undoing a file the agent created is not supported yet.',
  delete: 'Undoing a file the agent deleted is not supported yet.',
  move: 'Undoing a file the agent moved is not supported yet.',
  copy: 'Undoing a file the agent copied is not supported yet.',
}

/** Whether a file is read to be put back. */
const PUTS_BACK: { readonly [K in FileRead['kind']]: boolean } = {
  diff: false,
  undo: true,
  review: false,
}

/** Whether an undo of the file is on its way: another then would find the file changed by it. */
function underWay(tx: Tx, { session, path }: FileChange): boolean {
  const reads = Object.values(tx.state.reads).filter((read) => PUTS_BACK[read.kind])
  return [...reads, ...Object.values(tx.state.writes)].some(
    (undo) => 'path' in undo && undo.session === session && undo.path === path,
  )
}

export function onChangeUndo(tx: Tx, intent: Extract<CoreIntent, { type: 'change.undo' }>): void {
  const change: FileChange = { session: intent.session, path: intent.path, tools: intent.tools }
  const steps = stepsOf(tx, change)
  if (steps.length === 0) return log(tx, 'info', `no patch of ${intent.path} to undo`)
  const refused = steps.map((step) => REFUSED[step.patch.op]).find((why) => why !== null)
  if (refused) return notice(tx, intent.session, 'info', refused)
  if (!steps.every((step) => step.done)) {
    return notice(tx, intent.session, 'info', `${baseName(intent.path)} is not changed yet.`)
  }
  if (underWay(tx, change)) return log(tx, 'info', `${intent.path} is being undone already`)
  readFile(tx, intent.path, { kind: 'undo', ...change })
}

function stale(tx: Tx, change: FileChange): void {
  const [only, ...more] = stepsOf(tx, change)
  const title = only && more.length === 0 ? toolTitle(tx, change.session, only.tool) : null
  const since = title ? ` since “${title}”` : ' since'
  const text = `${baseName(change.path)} has changed${since}; nothing was undone.`
  notice(tx, change.session, 'warning', text)
}

/** The file read for an undo came back: the changes are undone on it and written. */
export function undoRead(tx: Tx, change: FileChange, text: string | null): void {
  const steps = stepsOf(tx, change)
  if (steps.length === 0) return
  const before = text === null ? null : undone(text, steps)
  if (text === null || before === null) return stale(tx, change)
  const request = nextSeq(tx)
  tx.state = { ...tx.state, writes: { ...tx.state.writes, [request]: change } }
  effect(tx, { kind: 'write', request, path: change.path, expected: text, text: before })
}

export function onWritten(tx: Tx, request: number, ok: boolean): void {
  const change = tx.state.writes[request]
  if (!change) return log(tx, 'debug', `a write answer to no write (${request})`)
  tx.state = { ...tx.state, writes: without(tx.state.writes, request) }
  if (!ok) return stale(tx, change)
  for (const { tool } of stepsOf(tx, change)) {
    const item = findTool(tx, change.session, tool)
    const back = [...new Set([...(item?.undone ?? []), change.path])]
    if (item) put(tx, change.session, { ...item, undone: back })
  }
  notice(tx, change.session, 'info', `Restored ${baseName(change.path)}.`)
}
