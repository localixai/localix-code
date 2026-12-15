/**
 * The person's acts on the board, each a change of localixd's task sent as the person's at the
 * revision the view holds (`mutations.ts`):
 * move a task to any column (Done is accepting it; past the Doing limit too) before another or at
 * the column's end; write its note; comment; send it back from Review to the top of Todo with
 * what is still wrong, its block and result cleared; unblock it; and set the project's Doing
 * limit. localixd keeps the steps and the order; nothing is kept here.
 */
import type { TaskIntent, TaskView } from '@localix-code/contracts'

import type { Tx } from '../tx.ts'
import { gone, send, update } from './mutations.ts'
import { heldTask } from './state.ts'

/** The task at the top of `column` in `task`'s project, itself aside; null when none. */
function topOf(tx: Tx, task: TaskView, column: string): string | null {
  const tops = Object.values(tx.state.view.tasks.byId)
    .filter((one) => one.projectId === task.projectId && one.id !== task.id)
    .filter((one) => one.column === column && one.archivedAt === null)
    .toSorted((a, b) => a.order - b.order)
  return tops[0]?.id ?? null
}

type Acts = {
  readonly [T in TaskIntent['type']]?: (tx: Tx, intent: Extract<TaskIntent, { type: T }>) => void
}

export const BOARD_ACTS = {
  'task.move': (tx, intent) =>
    update(tx, intent.operation, intent.task, {
      column: intent.column,
      ...(intent.before === null ? {} : { before: intent.before }),
    }),
  'task.note': (tx, intent) => update(tx, intent.operation, intent.task, { note: intent.note }),
  'task.comment': (tx, intent) =>
    update(tx, intent.operation, intent.task, { comment: intent.text.trim() }),
  'task.sendBack': (tx, intent) => {
    const held = heldTask(tx, intent.task)
    if (held === undefined) return gone(tx)
    const top = topOf(tx, held, 'todo')
    update(tx, intent.operation, intent.task, {
      column: 'todo',
      ...(top === null ? {} : { before: top }),
      comment: intent.text.trim(),
      ...(held.blocked === null ? {} : { blocked: '' }),
      ...(held.result === null ? {} : { result: '' }),
    })
  },
  'task.unblock': (tx, intent) => update(tx, intent.operation, intent.task, { blocked: '' }),
  'task.limit': (tx, intent) => {
    const params = { operationId: intent.operation, root: intent.root, doing: intent.doing }
    send(tx, intent.operation, null, { method: '_ai.localix/work/limit', params })
  },
} satisfies Acts
