/**
 * The shapes the core keeps of the tasks (TERM-118 E6), apart from the code that keeps them, so
 * the core's own state can name them without importing that code: the machine's state of the
 * tasks, a list followed, a change as it was sent, and the tags their answers come back with.
 */
import type {
  ListingPhase,
  OpenedTask,
  PendingState,
  TaskProject,
  TaskShelf,
} from '@localix-code/contracts'
import type {
  WorkCreateParams,
  WorkDeleteParams,
  WorkLimitParams,
  WorkUpdateParams,
} from '@localix-ai/localixd-sdk'

/** A list followed: a project's active or archived tasks. */
export interface Shelf {
  readonly root: string
  readonly shelf: TaskShelf
  readonly phase: ListingPhase
  /** Its project, once the daemon named it (a folder with no task yet has none). */
  readonly projectId: string | null
  /** The cursor its first page was read at. */
  readonly first: string | null
}

/** A change as it was sent: sent again, it is sent the same, with the same operation id. */
export type WorkCall =
  | { readonly method: '_ai.localix/work/create'; readonly params: WorkCreateParams }
  | { readonly method: '_ai.localix/work/update'; readonly params: WorkUpdateParams }
  | { readonly method: '_ai.localix/work/delete'; readonly params: WorkDeleteParams }
  | { readonly method: '_ai.localix/work/limit'; readonly params: WorkLimitParams }

interface SentChange {
  readonly call: WorkCall
  readonly task: string | null
  readonly state: PendingState
}

export interface TasksCore {
  /** The machine's cursor: every change up to it is in the view. Null: none confirmed yet. */
  readonly cursor: string | null
  /** Moved at every reset: an answer to a list read before it is let go. */
  readonly generation: number
  readonly shelves: Readonly<Record<string, Shelf>>
  /** Each task deleted, by id, with the revision it went at. */
  readonly gone: Readonly<Record<string, number>>
  readonly sent: Readonly<Record<string, SentChange>>
  readonly catchingUp: boolean
  readonly problem: string | null
  /** The operation whose refusal `problem` says; null for a problem of no one change. */
  readonly refused: string | null
  /**
   * The person's changes of a task waiting for the one sent before them, by task: each goes, in
   * order, at the revision that one's answer brings, so two quick changes never meet each other.
   */
  readonly queued: Readonly<Record<string, readonly QueuedChange[]>>
  /** The operations answered last, the newest last (`TasksStatus.answered`). */
  readonly answered: readonly string[]
  /** Each project's Doing limit as last read or told, by project id. */
  readonly projects: Readonly<Record<string, TaskProject>>
  /** The task open as the place of work (`open.ts`). */
  readonly opened: OpenedTask | null
  /** The last epoch given: each open, close and change of the thing open takes the next. */
  readonly epoch: number
}

/** A change of a task held back until the one sent before it is answered. */
export interface QueuedChange {
  readonly operation: string
  readonly change: Omit<WorkUpdateParams, 'operationId' | 'workId' | 'revision' | 'actor'>
}

/** The tag a list's page comes back with. */
export interface ListTag {
  readonly kind: 'workList'
  readonly key: string
  readonly generation: number
  readonly page: number
}

/** The tag a change's answer comes back with. */
export interface ChangeTag {
  readonly kind: 'workChange'
  readonly operation: string
}
