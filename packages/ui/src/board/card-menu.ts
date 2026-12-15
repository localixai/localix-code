/**
 * A card's menu: Open; Accept and Send Back… for a card in Review; Unblock for a blocked one; Run
 * in Chat for one waiting; then Move To each column (the one it is in checked); Discard for one not
 * closed; and Delete…, which opens the card with its Delete armed, never one pick from gone.
 */
import type { TaskColumn, TaskView } from '@localix-code/contracts'
import { TASK_COLUMN_TITLE, TASK_COLUMNS } from '@localix-code/contracts'

import type { ListEntry } from '../controls/option-list.tsx'
import type { BoardActs } from './board-acts.ts'
import { closed, waiting } from './card-facts.ts'

/** What the board does for a card beyond localixd: open it, to send back or to delete. */
export interface CardOpen {
  readonly open: (task: TaskView, mode?: 'sendBack' | 'delete') => void
}

const MOVE = 'move:'

export function menuOf(task: TaskView): readonly ListEntry[] {
  const review = task.column === 'review'
  const firsts: readonly (ListEntry | false)[] = [
    { id: 'open', label: 'Open' },
    review && { id: 'accept', label: 'Accept' },
    review && { id: 'sendBack', label: 'Send Back…' },
    task.blocked !== null && { id: 'unblock', label: 'Unblock' },
    waiting(task) && { id: 'run', label: task.chat === null ? 'Run in Chat' : 'Open Chat' },
  ]
  const moves: readonly ListEntry[] = TASK_COLUMNS.map((column) => ({
    id: `${MOVE}${column}`,
    label: TASK_COLUMN_TITLE[column],
    group: 'Move To',
    checked: column === task.column,
    disabled: column === task.column,
  }))
  const lasts: readonly (ListEntry | false)[] = [
    !closed(task) && { id: 'discard', label: 'Discard', divided: true },
    { id: 'delete', label: 'Delete…', danger: true, divided: closed(task) },
  ]
  return [...firsts, ...moves, ...lasts].filter((entry): entry is ListEntry => entry !== false)
}

const PICKS: {
  readonly [id: string]: (task: TaskView, acts: BoardActs, open: CardOpen) => void
} = {
  open: (task, _acts, open) => open.open(task),
  accept: (task, acts) => void acts.move(task, 'done'),
  sendBack: (task, _acts, open) => open.open(task, 'sendBack'),
  unblock: (task, acts) => void acts.unblock(task),
  run: (task, acts) => acts.run(task),
  discard: (task, acts) => void acts.move(task, 'discarded'),
  delete: (task, _acts, open) => open.open(task, 'delete'),
}

/** Does what the entry `id` of a card's menu says. */
export function pickFor(task: TaskView, acts: BoardActs, open: CardOpen) {
  return (entry: ListEntry): void => {
    if (entry.id.startsWith(MOVE)) {
      acts.move(task, entry.id.slice(MOVE.length) as TaskColumn)
      return
    }
    PICKS[entry.id]?.(task, acts, open)
  }
}
