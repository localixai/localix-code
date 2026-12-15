/**
 * The person's tasks on one machine (TERM-118 E6): what localixd keeps for every client of it
 * (`_ai.localix/work/*`), with or without a chat, so a task made on one device is there on
 * another. A page follows a project's tasks (its active ones, or its archived ones) and sees them
 * as the core keeps them current; it makes, renames, archives, links and deletes a task by
 * intents, each carrying an operation id the page made, so a change sent again after a lost
 * answer is the same change. One core speaks to one machine: tasks of two machines, or of two
 * projects named alike on two machines, never meet in one state.
 */
import type { SessionId } from './brand.ts'

/** What a task links to: a file or folder under its root, a Git branch, a terminal. */
export type TaskLink =
  | { readonly kind: 'file'; readonly path: string }
  /** `repo`: the repository's folder under the root; null for the root's own. */
  | { readonly kind: 'gitBranch'; readonly repo: string | null; readonly branch: string }
  | { readonly kind: 'terminal'; readonly terminal: string }

/**
 * The board's columns, left to right (`_ai.localix/work/*` `column`): ideas waiting, ready, in
 * work, handed in for the person, accepted by them, given up. The daemon's list is open: a task in
 * a column this client does not know keeps that name and is shown apart, never in another.
 */
export const TASK_COLUMNS = ['backlog', 'todo', 'doing', 'review', 'done', 'discarded'] as const
export type TaskColumn = (typeof TASK_COLUMNS)[number]

/** Each column's name as every surface says it (the board, the `@` list, a card's chip). */
export const TASK_COLUMN_TITLE: { readonly [C in TaskColumn]: string } = {
  backlog: 'Backlog',
  todo: 'Todo',
  doing: 'Doing',
  review: 'Review',
  done: 'Done',
  discarded: 'Discarded',
}

/** Whether `column` is one this client knows. */
export const knownColumn = (column: string): column is TaskColumn =>
  (TASK_COLUMNS as readonly string[]).includes(column)

/** A column's name as shown: a known one's title, a new one's own name with a capital. */
export const columnTitle = (column: string): string =>
  knownColumn(column) ? TASK_COLUMN_TITLE[column] : column.charAt(0).toUpperCase() + column.slice(1)

/** Where a column stands on the board: the known ones in order, a new one after them. */
export const columnPlace = (column: string): number =>
  knownColumn(column) ? TASK_COLUMNS.indexOf(column) : TASK_COLUMNS.length

/**
 * One thing that happened to a task, as localixd keeps its last 50: when, who (`person`, `agent`
 * for the main agent, a worker's name, or an actor's kind this client does not know), from which
 * device, the column it moved to and what was said (a comment, a result, a reason).
 */
export interface TaskStep {
  readonly at: number
  readonly by: string
  readonly device: string
  readonly to: string | null
  readonly text: string | null
}

/** One task as a page shows it. Times are ms since the epoch. */
export interface TaskView {
  readonly id: string
  readonly projectId: string
  /** Its project's root, by its real path. */
  readonly root: string
  readonly title: string
  /** 1 when made, one more at every change; a change is sent at the revision read. */
  readonly revision: number
  readonly createdAt: number
  readonly updatedAt: number
  /** When it was archived; null while it is active. */
  readonly archivedAt: number | null
  /** Its chat, when it has one (a chat is one task's at most). */
  readonly chat: SessionId | null
  /** Its links, in the order added; one of a kind this client does not know is left out. */
  readonly links: readonly TaskLink[]
  /** Its column: one of `TASK_COLUMNS`, or one a later daemon added, kept as it came. */
  readonly column: string
  /** Its place in the column, the lowest first; the daemon gives it. */
  readonly order: number
  /** Its note, any lines; null when empty. */
  readonly note: string | null
  /** The worker that holds it; null when nobody does (the agent's, or no one's yet). */
  readonly worker: string | null
  /** Why it is blocked; null while it is not. */
  readonly blocked: string | null
  /** What was handed in; null until something was. */
  readonly result: string | null
  /** Its last steps, the oldest first. */
  readonly steps: readonly TaskStep[]
}

/** A project as the board reads it: how many tasks one worker, or the agent, holds in Doing. */
export interface TaskProject {
  readonly projectId: string
  /** Its root, by its real path, or as the page named it when only a list said its limit. */
  readonly root: string
  readonly doingLimit: number
}

/** How many answered operations the status names. */
export const ANSWERED_KEPT = 16

/** The most a person may set a project's Doing limit to; the least is 1. */
export const DOING_LIMIT_MOST = 9

export const TASK_SHELVES = ['active', 'archived'] as const
/** A project's tasks are read as two lists: the active ones, and the archived ones. */
export type TaskShelf = (typeof TASK_SHELVES)[number]

export const LISTING_PHASES = ['loading', 'ready', 'failed'] as const
export type ListingPhase = (typeof LISTING_PHASES)[number]

/** A list a page follows: a project's active or archived tasks, and how far it is read. */
export interface TaskListing {
  /** The root the page follows it by, as the page named it. */
  readonly root: string
  readonly shelf: TaskShelf
  readonly phase: ListingPhase
}

/** What a change sent is doing: waiting for its answer, or its answer lost with the connection. */
export const PENDING_STATES = ['sent', 'unsure'] as const
export type PendingState = (typeof PENDING_STATES)[number]

/** A change to the tasks the page sent and the daemon has not answered. */
export interface PendingTask {
  readonly operation: string
  /** The task it changes; null for a task being made. */
  readonly task: string | null
  readonly state: PendingState
  /**
   * Whether sending it again is safe after its answer was lost: a change of a task is sent at a
   * revision, so a second copy of one that was made is refused; a task made again would be
   * made twice once the daemon has let its receipt go, so a make is never offered again.
   */
  readonly retry: boolean
}

/**
 * The task open as the page's place of work (TERM-118 E6.3): its project is the workspace's
 * folder, and what it links to is opened one at a time on the person's word. `epoch` moves at
 * every open, close and change of the thing open, so a read begun for what was open before is
 * known late and let go.
 */
export interface OpenedTask {
  readonly task: string
  readonly epoch: number
  /** The link open in it; null for none (or its chat, which the session's own view shows). */
  readonly resource: TaskLink | null
}

/** A terminal's size in cells, as a page that shows one gives it. */
export interface CellSize {
  readonly cols: number
  readonly rows: number
}

/** What a page knows of the tasks besides the tasks themselves. */
export interface TasksStatus {
  readonly listings: readonly TaskListing[]
  /** Back after a drop: what is shown may be behind until the catch-up is taken. */
  readonly catchingUp: boolean
  readonly pending: readonly PendingTask[]
  /** What the last change could not do, in words for the person; null when nothing. */
  readonly problem: string | null
  /**
   * The operation `problem` is about, when a change was refused: the page that sent it keeps
   * what the person wrote for it (a note, a comment) instead of letting it go.
   */
  readonly refused: string | null
  /**
   * The operations localixd answered last (at most `ANSWERED_KEPT`, the newest last): a page
   * that sent words knows its change was kept even when its wait and its answer came at once.
   */
  readonly answered: readonly string[]
  readonly opened: OpenedTask | null
  /** The projects whose Doing limit is known, by the lists read and the changes told. */
  readonly projects: readonly TaskProject[]
}

export interface TasksView {
  /** The tasks of the projects followed, by id. */
  readonly byId: Readonly<Record<string, TaskView>>
  readonly status: TasksStatus
}

export const EMPTY_TASKS: TasksView = {
  byId: {},
  status: {
    listings: [],
    catchingUp: false,
    pending: [],
    problem: null,
    refused: null,
    answered: [],
    opened: null,
    projects: [],
  },
}

/** The pages' acts on the tasks, by their type. */
export const TASK_INTENT_NAMES = [
  'tasks.follow',
  'tasks.unfollow',
  'task.create',
  'task.rename',
  'task.move',
  'task.note',
  'task.comment',
  'task.sendBack',
  'task.unblock',
  'task.limit',
  'task.archive',
  'task.chat',
  'task.link',
  'task.delete',
  'task.retry',
  'task.dismiss',
  'task.open',
  'task.close',
  'task.openChat',
  'task.openResource',
] as const

/** An operation id: the daemon takes 1 to 64 of `A-Z a-z 0-9 _ -`. */
export const OPERATION_ID = /^[A-Za-z0-9_-]{1,64}$/

export type TaskIntent =
  /** Read a project's tasks of one shelf and keep them current; stop. */
  | { readonly type: 'tasks.follow'; readonly root: string; readonly shelf: TaskShelf }
  | { readonly type: 'tasks.unfollow'; readonly root: string; readonly shelf: TaskShelf }
  /**
   * Make a task in the project of `root`, with a chat already there when `chat` names one, at
   * the end of `column` (null: Backlog, where what the person writes down waits).
   */
  | {
      readonly type: 'task.create'
      readonly operation: string
      readonly root: string
      readonly title: string
      readonly chat: SessionId | null
      readonly column: TaskColumn | null
    }
  | {
      readonly type: 'task.rename'
      readonly operation: string
      readonly task: string
      readonly title: string
    }
  /**
   * The person's acts on the board, each as the person (`actor`): move it to `column` (any, past
   * the Doing limit too; Done is accepting it), before the task `before` of that column or at its
   * end; write its note (empty clears it); comment on it; send it back from Review to the top of
   * Todo with what is still wrong; unblock it; set the project's Doing limit (1 to 9).
   */
  | {
      readonly type: 'task.move'
      readonly operation: string
      readonly task: string
      readonly column: TaskColumn
      readonly before: string | null
    }
  | {
      readonly type: 'task.note'
      readonly operation: string
      readonly task: string
      readonly note: string
    }
  | {
      readonly type: 'task.comment'
      readonly operation: string
      readonly task: string
      readonly text: string
    }
  | {
      readonly type: 'task.sendBack'
      readonly operation: string
      readonly task: string
      readonly text: string
    }
  | { readonly type: 'task.unblock'; readonly operation: string; readonly task: string }
  | {
      readonly type: 'task.limit'
      readonly operation: string
      readonly root: string
      readonly doing: number
    }
  /** Archive it (`archived`), or bring it back. */
  | {
      readonly type: 'task.archive'
      readonly operation: string
      readonly task: string
      readonly archived: boolean
    }
  /** Give it a chat, or take its chat off (`chat` null), the chat left as it is. */
  | {
      readonly type: 'task.chat'
      readonly operation: string
      readonly task: string
      readonly chat: SessionId | null
    }
  | {
      readonly type: 'task.link'
      readonly operation: string
      readonly task: string
      readonly add: readonly TaskLink[]
      readonly remove: readonly TaskLink[]
    }
  | { readonly type: 'task.delete'; readonly operation: string; readonly task: string }
  /** Send again a change whose answer was lost, as it was sent; or let it go. */
  | { readonly type: 'task.retry'; readonly operation: string }
  | { readonly type: 'task.dismiss'; readonly operation: string }
  /**
   * Make a task the place of work: its project the workspace's folder, nothing else started (no
   * chat made, no branch switched, no terminal opened, nothing read ahead); close it, leaving its
   * chat and terminals running.
   */
  | { readonly type: 'task.open'; readonly task: string }
  | { readonly type: 'task.close' }
  /** Open the task's chat: the session resumed as any chat is, its questions shown, none answered. */
  | { readonly type: 'task.openChat'; readonly task: string }
  /**
   * Open one of the task's links: a terminal is attached to as it runs (`size` its cells), a file
   * or a branch is read by the page through the runtime's reader.
   */
  | {
      readonly type: 'task.openResource'
      readonly task: string
      readonly link: TaskLink
      readonly size: CellSize | null
    }
