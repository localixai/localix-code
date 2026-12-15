/**
 * The project's board as localixd keeps it (`_ai.localix/work/*`, TERM-118 E6.6), pure: the six
 * columns in order, each column's cards by the place localixd gives them, a column a later daemon
 * added shown apart after them (never its cards in another), what a card dropped somewhere asks of
 * localixd, the Doing limit, and what a card run in a chat sends first. Archived tasks stay off the
 * board. Nothing here keeps a copy.
 */
import type {
  DraftPart,
  TaskColumn,
  TaskIntent,
  TaskView,
  TasksView,
} from '@localix-code/contracts'
import { columnPlace, OPERATION_ID, TASK_COLUMNS } from '@localix-code/contracts'

/** What an empty column says: what waits there, one quiet line. */
export const COLUMN_EMPTY: { readonly [C in TaskColumn]: string } = {
  backlog: 'Ideas wait here until moved to Todo',
  todo: 'Cards ready for an agent',
  doing: 'Cards an agent is working on',
  review: 'Work waiting for you to accept',
  done: 'Cards you accepted',
  discarded: 'Cards given up',
}

/** The columns folded to a rail while they hold nothing: the ones a person rarely works in. */
const FOLDS_EMPTY: { readonly [C in TaskColumn]: boolean } = {
  backlog: true,
  todo: false,
  doing: false,
  review: true,
  done: true,
  discarded: true,
}

/** Whether a column starts folded: one of those, empty; a new kind of column never. */
export const foldedAtFirst = (column: string, count: number): boolean =>
  count === 0 && (TASK_COLUMNS as readonly string[]).includes(column)
    ? FOLDS_EMPTY[column as TaskColumn]
    : false

/** One column as the board draws it: its name as localixd has it, and its cards in their order. */
export interface BoardColumn {
  readonly column: string
  readonly cards: readonly TaskView[]
}

const bare = (path: string): string => (path.length > 1 ? path.replace(/[\\/]+$/, '') : path)

/** Whether `task` is of the project at `root` (as the page names it, by its real path). */
const ofRoot = (task: TaskView, root: string): boolean => bare(task.root) === bare(root)

/** The project's active tasks. */
export const cardsOf = (tasks: TasksView, root: string): TaskView[] =>
  Object.values(tasks.byId).filter((task) => ofRoot(task, root) && task.archivedAt === null)

/** Cards by their place, the lowest first; two at one place by when they were made. */
const byPlace = (a: TaskView, b: TaskView): number =>
  a.order - b.order || a.createdAt - b.createdAt || a.id.localeCompare(b.id)

/**
 * The board of the project at `root`: the six columns always, in order, then each column a
 * later daemon added that holds a card.
 */
export function columnsOf(tasks: TasksView, root: string): readonly BoardColumn[] {
  const by = new Map<string, TaskView[]>(TASK_COLUMNS.map((column) => [column, []]))
  for (const task of cardsOf(tasks, root)) {
    const list = by.get(task.column) ?? []
    list.push(task)
    by.set(task.column, list)
  }
  return [...by.entries()]
    .toSorted(([a], [b]) => columnPlace(a) - columnPlace(b))
    .map(([column, cards]) => ({ column, cards: cards.toSorted(byPlace) }))
}

/** Whether the board has read its list: false while it is still loading. */
export function readOf(tasks: TasksView, root: string): 'loading' | 'ready' | 'failed' {
  const mine = tasks.status.listings.filter(
    (listing) => listing.shelf === 'active' && bare(listing.root) === bare(root),
  )
  if (mine.some((listing) => listing.phase === 'failed')) return 'failed'
  return mine.length > 0 && mine.every((listing) => listing.phase === 'ready') ? 'ready' : 'loading'
}

/** The project's Doing limit: the one localixd said for it, else 1, its first. */
export function limitOf(tasks: TasksView, root: string): number {
  const ids = new Set(cardsOf(tasks, root).map((task) => task.projectId))
  const project = tasks.status.projects.find(
    (one) => ids.has(one.projectId) || bare(one.root) === bare(root),
  )
  return project?.doingLimit ?? 1
}

let made = 0

/** A new operation id for a change the board sends (`OPERATION_ID`): unique in this page. */
export function operationOf(now: number = Date.now()): string {
  made += 1
  const id = `b${now.toString(36)}${made.toString(36)}${Math.random().toString(36).slice(2, 8)}`
  return OPERATION_ID.test(id) ? id : `b${made}`
}

/**
 * What a card dropped in `column`, before the card `before` (null: at its end), asks of
 * localixd; null when it would stay where it is.
 */
export function movedTo(
  task: TaskView,
  to: { readonly column: TaskColumn; readonly before: string | null },
  among: readonly TaskView[],
  operation: string,
): TaskIntent | null {
  if (to.before === task.id) return null
  if (task.column === to.column) {
    const rest = among.filter((one) => one.id !== task.id)
    const next = rest[among.findIndex((one) => one.id === task.id)]?.id ?? null
    if (next === to.before) return null
  }
  return { type: 'task.move', operation, task: task.id, column: to.column, before: to.before }
}

/** A card's title as localixd takes it: one line, 1 to 200 characters; null when it says nothing. */
export function titleOf(typed: string): string | null {
  const line = typed.split(/\s+/).filter(Boolean).join(' ')
  if (line === '') return null
  return Array.from(line).slice(0, 200).join('')
}

/**
 * What a card run in a chat sends first: which task is the chat's, attached as the card's chip
 * so the agent reads it whole, and how it ends.
 */
export function runParts(task: TaskView): readonly DraftPart[] {
  return [
    { kind: 'text', text: 'Work this task of the project in Localix Code: ' },
    { kind: 'ref', ref: { kind: 'card', card: task.id, label: task.title } },
    {
      kind: 'text',
      text: ' Do what its title and note ask. When it is done and checked, say what you did and how you checked it.',
    },
  ]
}
