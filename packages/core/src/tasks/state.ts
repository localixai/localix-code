/**
 * What the core keeps of the tasks beyond the view (TERM-118 E6.1): the machine's one confirmed
 * cursor, each list followed (its first page's cursor, how far it is read, the generation its
 * answers must carry), the revisions tasks were deleted at, and the changes sent. The tasks
 * themselves are the view's (`view.tasks.byId`): a task is taken only at a revision past the one
 * held and past the one it was deleted at, so an answer that comes late never brings back what a
 * later change replaced or removed.
 */
import type {
  TaskLink,
  TaskListing,
  TaskProject,
  TaskShelf,
  TasksStatus,
  TaskView,
} from '@localix-code/contracts'

import type { Tx } from '../tx.ts'
import { emit } from '../tx.ts'
import type { Shelf, TasksCore, WorkCall } from './types.ts'

export const NO_TASKS: TasksCore = {
  cursor: null,
  generation: 0,
  shelves: {},
  gone: {},
  sent: {},
  catchingUp: false,
  problem: null,
  refused: null,
  answered: [],
  queued: {},
  projects: {},
  opened: null,
  epoch: 0,
}

/**
 * At most this many deletions are remembered; past it the older half goes (a reset forgets them
 * all), and the caller lets go of every answer still on its way (`sync.ts`).
 */
export const GONE_KEPT = 4096

export const shelfKey = (shelf: TaskShelf, root: string): string => `${shelf}\u0000${root}`

export function setTasks(tx: Tx, change: Partial<TasksCore>): void {
  tx.state = { ...tx.state, tasks: { ...tx.state.tasks, ...change } }
}

export const heldTask = (tx: Tx, id: string): TaskView | undefined => tx.state.view.tasks.byId[id]

/** Whether a task of `root` (or of the project `projectId`) belongs to a list followed. */
export function followed(tx: Tx, root: string, projectId: string): boolean {
  return Object.values(tx.state.tasks.shelves).some(
    (shelf) => shelf.root === root || shelf.projectId === projectId,
  )
}

/** A task as the daemon has it now: shown, unless the view holds it as new or it was deleted. */
export function take(tx: Tx, task: TaskView): void {
  if ((tx.state.tasks.gone[task.id] ?? 0) >= task.revision) return
  const held = heldTask(tx, task.id)
  if (held !== undefined && held.revision >= task.revision) return
  if (held === undefined && !followed(tx, task.root, task.projectId)) return
  emit(tx, { op: 'task', task })
}

/**
 * A task deleted at `revision`: remembered, and taken out of the view if held older. True when
 * older deletions were let go to make room.
 */
export function forget(tx: Tx, id: string, revision: number): boolean {
  const { gone } = tx.state.tasks
  let dropped = false
  if ((gone[id] ?? 0) < revision) {
    const kept = Object.entries({ ...gone, [id]: revision })
    dropped = kept.length > GONE_KEPT
    setTasks(tx, { gone: Object.fromEntries(dropped ? kept.slice(-GONE_KEPT / 2) : kept) })
  }
  const held = heldTask(tx, id)
  if (held !== undefined && held.revision < revision) emit(tx, { op: 'task.remove', id })
  return dropped
}

/**
 * Whether a change whose answer was lost is safe to send again: a change of a task is sent at a
 * revision, so a copy of one that was made is refused; a make has no revision, and once the
 * daemon let its receipt go (it keeps a device's last 256) a copy would make a second task.
 */
export const SAFE_AGAIN: { readonly [M in WorkCall['method']]: boolean } = {
  '_ai.localix/work/create': false,
  '_ai.localix/work/update': true,
  '_ai.localix/work/delete': true,
  '_ai.localix/work/limit': true,
}

/**
 * A project's Doing limit as the daemon said it. A list (`told` false) names its root only as the
 * page asked, so it keeps the real root a change told before; the root is only how a page finds
 * its folder's project.
 */
export function takeProject(tx: Tx, project: TaskProject, told = true): void {
  const held = tx.state.tasks.projects[project.projectId]
  const kept = told || held === undefined ? project : { ...project, root: held.root }
  if (held !== undefined && JSON.stringify(held) === JSON.stringify(kept)) return
  setTasks(tx, { projects: { ...tx.state.tasks.projects, [project.projectId]: kept } })
}

const listingOf = (shelf: Shelf): TaskListing => ({
  root: shelf.root,
  shelf: shelf.shelf,
  phase: shelf.phase,
})

const sameLink = (a: TaskLink, b: TaskLink): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Whether `task` (as held now) still links to `link`. */
export const linksTo = (task: TaskView, link: TaskLink): boolean =>
  task.links.some((each) => sameLink(each, link))

/** The task open, or the thing open in it, as it now is: a task gone closes; a link gone shuts. */
function settleOpened(tx: Tx): void {
  const { opened, epoch } = tx.state.tasks
  if (opened === null) return
  const task = heldTask(tx, opened.task)
  if (task === undefined) return setTasks(tx, { opened: null, epoch: epoch + 1 })
  if (opened.resource !== null && !linksTo(task, opened.resource)) {
    setTasks(tx, { opened: { ...opened, resource: null, epoch: epoch + 1 }, epoch: epoch + 1 })
  }
}

/** What the page is told besides the tasks, posted only when it changed. */
export function showStatus(tx: Tx): void {
  settleOpened(tx)
  const tasks = tx.state.tasks
  const status: TasksStatus = {
    listings: Object.values(tasks.shelves).map(listingOf),
    catchingUp: tasks.catchingUp,
    pending: Object.entries(tasks.sent).map(([operation, sent]) => ({
      operation,
      task: sent.task,
      state: sent.state,
      retry: SAFE_AGAIN[sent.call.method],
    })),
    problem: tasks.problem,
    refused: tasks.refused,
    answered: tasks.answered,
    opened: tasks.opened,
    projects: Object.values(tasks.projects),
  }
  if (JSON.stringify(status) === JSON.stringify(tx.state.view.tasks.status)) return
  emit(tx, { op: 'tasks.status', status })
}
