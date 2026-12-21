/**
 * The lists a page follows (TERM-118 E6.2, TERM-161): a project's active or archived tasks, read
 * page by page (`_ai.localix/work/list`, 100 to a page) on every connection and then kept current
 * by the changes the daemon tells. The tasks shown stay while a list is read again; at its last
 * page every task of it that neither its pages nor a note meanwhile named is gone (deleted while
 * away). An answer carries the generation it was asked in, so one read before a reset or for a
 * list let go is not taken.
 */
import type { TaskShelf, TaskView } from '@localix-code/contracts'

import type { CallError } from '../link.ts'
import type { Tx } from '../tx.ts'
import { call, emit, log } from '../tx.ts'
import type { Obj } from '../wire.ts'
import { list, num, obj, str } from '../wire.ts'
import { taskOf } from './read.ts'
import type { ListTag, Shelf } from './types.ts'
import { followed, setTasks, shelfKey, showStatus, take, takeProject } from './state.ts'

/** What a list asks besides its root: the archived tasks are a list of their own. */
const SHELF_PARAMS: { readonly [S in TaskShelf]: { readonly archived?: true } } = {
  active: {},
  archived: { archived: true },
}

function setShelf(tx: Tx, key: string, shelf: Shelf | null): void {
  const { [key]: _was, ...rest } = tx.state.tasks.shelves
  setTasks(tx, { shelves: shelf === null ? rest : { ...rest, [key]: shelf } })
}

/** Ask one page of a list; the first starts it over. */
function ask(tx: Tx, shelf: Shelf, page: string | null, number: number): void {
  const key = shelfKey(shelf.shelf, shelf.root)
  const params = {
    root: shelf.root,
    ...SHELF_PARAMS[shelf.shelf],
    ...(page === null ? {} : { page }),
  }
  const tag: ListTag = {
    kind: 'workList',
    key,
    generation: tx.state.tasks.generation,
    page: number,
  }
  call(tx, '_ai.localix/work/list', params, tag)
}

/** Read a list again from its first page (followed anew, after a reset, after a drop). */
export function relist(tx: Tx, shelf: Shelf): void {
  setShelf(tx, shelfKey(shelf.shelf, shelf.root), { ...shelf, phase: 'loading', seen: [] })
  if (tx.state.conn.greeted) ask(tx, shelf, null, 0)
}

export function follow(tx: Tx, root: string, shelf: TaskShelf): void {
  if (tx.state.tasks.shelves[shelfKey(shelf, root)] !== undefined) return
  relist(tx, { root, shelf, phase: 'loading', projectId: null, seen: [] })
  showStatus(tx)
}

/** Stop following a list; the tasks no other list followed holds go from the view. */
export function unfollow(tx: Tx, root: string, shelf: TaskShelf): void {
  const key = shelfKey(shelf, root)
  if (tx.state.tasks.shelves[key] === undefined) return
  setShelf(tx, key, null)
  const left = (task: TaskView) => !followed(tx, task.root, task.projectId)
  for (const task of Object.values(tx.state.view.tasks.byId).filter(left)) {
    emit(tx, { op: 'task.remove', id: task.id })
  }
  showStatus(tx)
}

/** A page read: its tasks taken, the next asked, the list ready after the last. */
export function onListed(tx: Tx, tag: ListTag, result: unknown): void {
  const shelf = tx.state.tasks.shelves[tag.key]
  if (shelf === undefined || tag.generation !== tx.state.tasks.generation) return
  const answer = obj(result)
  const projectId = str(answer, 'projectId') ?? shelf.projectId
  const work = list(answer, 'work')
  const seen = [...shelf.seen, ...work.flatMap((entry) => str(entry, 'workId') ?? [])]
  const doingLimit = num(answer, 'doingLimit')
  if (projectId !== null && doingLimit !== null) {
    takeProject(tx, { projectId, root: shelf.root, doingLimit }, false)
  }
  const next = str(answer, 'nextPage')
  const phase = next === null ? 'ready' : 'loading'
  setShelf(tx, tag.key, { ...shelf, projectId, seen: next === null ? [] : seen, phase })
  for (const entry of work) takeEntry(tx, entry)
  if (next !== null) ask(tx, shelf, next, tag.page + 1)
  else prune(tx, shelf, new Set(seen))
  showStatus(tx)
}

/** Whether a task held belongs to `shelf`: its project's root, and archived or not as it is. */
const ofShelf = (shelf: Shelf, task: TaskView): boolean =>
  task.root === shelf.root && (task.archivedAt !== null) === (shelf.shelf === 'archived')

/** A list read to its end: the tasks of it that the read did not meet are gone. */
function prune(tx: Tx, shelf: Shelf, seen: ReadonlySet<string>): void {
  for (const task of Object.values(tx.state.view.tasks.byId)) {
    if (ofShelf(shelf, task) && !seen.has(task.id)) emit(tx, { op: 'task.remove', id: task.id })
  }
}

/** A task a note named while a list of its project is read: met by that read. */
export function met(tx: Tx, task: TaskView): void {
  for (const [key, shelf] of Object.entries(tx.state.tasks.shelves)) {
    if (shelf.phase === 'loading' && shelf.root === task.root) {
      setShelf(tx, key, { ...shelf, seen: [...shelf.seen, task.id] })
    }
  }
}

function takeEntry(tx: Tx, entry: Obj): void {
  const task = taskOf(entry)
  if (task === null) return log(tx, 'debug', 'a task without its fields')
  take(tx, task)
}

/** A page not read: the list shows it failed; it is read again at the next connection. */
export function onListFailed(tx: Tx, tag: ListTag, error: CallError): void {
  const shelf = tx.state.tasks.shelves[tag.key]
  if (shelf === undefined || tag.generation !== tx.state.tasks.generation) return
  log(tx, 'warn', `the tasks of ${shelf.root} could not be read: ${error.message}`)
  setShelf(tx, tag.key, { ...shelf, phase: 'failed' })
  showStatus(tx)
}
