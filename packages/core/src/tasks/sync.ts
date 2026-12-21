/**
 * The tasks kept current (TERM-118 E6.2, TERM-161). Every change the daemon tells (`work/changed`,
 * `work/deleted`) is taken by revision. Back after a drop, every list followed is read again whole
 * (`list.ts`): the tasks shown stay until it ends, and those it no longer holds go then. There is
 * no cursor and no catch-up. The device's grant changed: every task is forgotten at once and every
 * list read again, so nothing it may no longer see stays. A change sent and not answered when the
 * connection went is marked unsure: whether it was made, the list read again shows.
 */
import type { ListingPhase } from '@localix-code/contracts'

import type { Tx } from '../tx.ts'
import { emit } from '../tx.ts'
import type { Obj } from '../wire.ts'
import { child, num, obj, str } from '../wire.ts'
import { met, relist } from './list.ts'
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
  if (task === null) return
  met(tx, task)
  take(tx, task)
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

export function onWorkChanged(tx: Tx, params: unknown): void {
  const note = obj(params)
  takeEntry(tx, child(note, 'work'))
  showStatus(tx)
}

/** A project's Doing limit changed (`work/projectChanged`). */
export function onProjectChanged(tx: Tx, params: unknown): void {
  const note = obj(params)
  takeOne(tx, child(note, 'project'))
  showStatus(tx)
}

export function takeOne(tx: Tx, entry: Obj | null): void {
  const project = projectOf(entry)
  if (project !== null) takeProject(tx, project)
}

export function onWorkDeleted(tx: Tx, params: unknown): void {
  const note = obj(params)
  forgetEntry(tx, child(note, 'deleted'))
  showStatus(tx)
}

/**
 * Every task forgotten and every list read again: the device's grant changed, so a link or a task
 * it may no longer see could be held at a revision that did not move.
 */
export function resetTasks(tx: Tx): void {
  const tasks = tx.state.tasks
  setTasks(tx, { generation: tasks.generation + 1, gone: {} })
  if (Object.keys(tx.state.view.tasks.byId).length > 0) {
    emit(tx, { op: 'tasks', tasks: { ...tx.state.view.tasks, byId: {} } })
  }
  for (const shelf of Object.values(tasks.shelves)) relist(tx, shelf)
  showStatus(tx)
}

/** The daemon is ready again: every list followed is read again whole, what is shown kept until
 *  each ends; an answer asked on the connection before is let go. */
export function tasksConnected(tx: Tx): void {
  const tasks = tx.state.tasks
  if (Object.keys(tasks.shelves).length === 0) return
  setTasks(tx, { generation: tasks.generation + 1 })
  for (const shelf of Object.values(tx.state.tasks.shelves)) relist(tx, shelf)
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
  setTasks(tx, { sent, queued: {} })
  if (held !== undefined) {
    setTasks(tx, {
      problem: 'Not connected to the machine; the change was not sent.',
      refused: held.operation,
    })
  }
  showStatus(tx)
}
