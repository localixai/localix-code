/**
 * The tasks kept current (TERM-118 E6.2). Every change the daemon tells (`work/changed`,
 * `work/deleted`) is taken by revision and moves the machine's cursor to its own. Back after a
 * drop, the core asks what changed since that cursor (`work/since`) instead of reading every list
 * again, and reads again only the lists the drop cut short; a cursor the daemon no longer knows
 * (`reset`, a restart, the grants changed) or a catch-up that failed forgets every task and reads
 * every list again. A change sent and not answered when the connection went is marked unsure:
 * whether it was made, the catch-up shows.
 */
import type { ListingPhase } from '@localix-code/contracts'

import type { CallError } from '../link.ts'
import type { Tx } from '../tx.ts'
import { call, emit, log } from '../tx.ts'
import type { Obj } from '../wire.ts'
import { child, list, num, obj, str } from '../wire.ts'
import { relist } from './list.ts'
import { projectOf, taskOf } from './read.ts'
import { forget, setTasks, showStatus, take, takeProject } from './state.ts'

/** Whether a list was read to its end, so the catch-up alone keeps it current. */
const WHOLE: { readonly [P in ListingPhase]: boolean } = {
  loading: false,
  ready: true,
  failed: false,
}

function takeEntry(tx: Tx, entry: Obj | null): void {
  const task = taskOf(entry)
  if (task !== null) take(tx, task)
}

/** A task gone (`WorkGone`): its id and the revision it went at. */
export function forgetEntry(tx: Tx, gone: Obj | null): void {
  const id = str(gone, 'workId')
  const revision = num(gone, 'revision')
  if (id !== null && revision !== null && forget(tx, id, revision)) letGoInFlight(tx)
}

/**
 * Deletions were let go: a page on its way could hold a task one of them removed, so every answer
 * on its way is let go and the lists not read to their end are read again.
 */
function letGoInFlight(tx: Tx): void {
  setTasks(tx, { generation: tx.state.tasks.generation + 1 })
  for (const shelf of Object.values(tx.state.tasks.shelves)) {
    if (!WHOLE[shelf.phase]) relist(tx, shelf)
  }
}

function moveCursor(tx: Tx, from: Obj | null): void {
  const cursor = str(from, 'cursor')
  if (cursor !== null) setTasks(tx, { cursor })
}

export function onWorkChanged(tx: Tx, params: unknown): void {
  const note = obj(params)
  takeEntry(tx, child(note, 'work'))
  moveCursor(tx, note)
  showStatus(tx)
}

/** A project's Doing limit changed (`work/projectChanged`). */
export function onProjectChanged(tx: Tx, params: unknown): void {
  const note = obj(params)
  takeOne(tx, child(note, 'project'))
  moveCursor(tx, note)
  showStatus(tx)
}

export function takeOne(tx: Tx, entry: Obj | null): void {
  const project = projectOf(entry)
  if (project !== null) takeProject(tx, project)
}

export function onWorkDeleted(tx: Tx, params: unknown): void {
  const note = obj(params)
  forgetEntry(tx, child(note, 'deleted'))
  moveCursor(tx, note)
  showStatus(tx)
}

/**
 * Every task forgotten and every list read again: the cursor can no longer be trusted, or the
 * device's grant changed, so a link or a task it may no longer see could be held at a revision
 * that did not move.
 */
export function resetTasks(tx: Tx): void {
  const tasks = tx.state.tasks
  setTasks(tx, { cursor: null, generation: tasks.generation + 1, gone: {}, catchingUp: false })
  if (Object.keys(tx.state.view.tasks.byId).length > 0) {
    emit(tx, { op: 'tasks', tasks: { ...tx.state.view.tasks, byId: {} } })
  }
  for (const shelf of Object.values(tasks.shelves)) relist(tx, shelf)
  showStatus(tx)
}

/**
 * The daemon is ready again: caught up from the cursor, the lists a drop cut short read again;
 * with no cursor, every list read again from none held.
 */
export function tasksConnected(tx: Tx): void {
  const tasks = tx.state.tasks
  if (Object.keys(tasks.shelves).length === 0) return
  if (tasks.cursor === null) return resetTasks(tx)
  setTasks(tx, { generation: tasks.generation + 1, catchingUp: true })
  call(tx, '_ai.localix/work/since', { cursor: tasks.cursor }, { kind: 'workSince' })
  for (const shelf of Object.values(tasks.shelves)) {
    if (!WHOLE[shelf.phase]) relist(tx, shelf)
  }
  showStatus(tx)
}

/** The connection went: what was sent and not answered may or may not have been made. */
export function tasksLost(tx: Tx): void {
  const sent = Object.fromEntries(
    Object.entries(tx.state.tasks.sent).map(([operation, change]) => [
      operation,
      { ...change, state: 'unsure' as const },
    ]),
  )
  // What waited for an answer the drop lost is not sent: the person sends it again, as they
  // would the change it waited for.
  const held = Object.values(tx.state.tasks.queued).flat()[0]
  setTasks(tx, { sent, catchingUp: false, queued: {} })
  if (held !== undefined) {
    setTasks(tx, {
      problem: 'Not connected to the machine; the change was not sent.',
      refused: held.operation,
    })
  }
  showStatus(tx)
}

export function onSince(tx: Tx, result: unknown): void {
  const answer = obj(result)
  if (answer?.['reset'] === true) return resetTasks(tx)
  for (const entry of list(answer, 'work')) takeEntry(tx, entry)
  for (const gone of list(answer, 'deleted')) forgetEntry(tx, gone)
  for (const project of list(answer, 'projects')) takeOne(tx, project)
  moveCursor(tx, answer)
  setTasks(tx, { catchingUp: false })
  showStatus(tx)
}

export function onSinceFailed(tx: Tx, error: CallError): void {
  log(tx, 'warn', `the tasks could not be caught up: ${error.message}`)
  resetTasks(tx)
}
