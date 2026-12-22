/**
 * What a card says of itself, pure: who holds it (a worker, the agent while it is in work, "was"
 * someone's once it waits again), what the person said when they sent it back, since when it is
 * where it is, its one quick action, and its history in words.
 */
import type { TaskColumn, TaskStep, TaskView } from '@localix-code/contracts'
import { columnTitle } from '@localix-code/contracts'

import type { IconName } from '../lib/icon-names.ts'

/** The columns where a card waits for someone to take it. */
const WAITS: { readonly [C in TaskColumn]: boolean } = {
  backlog: true,
  todo: true,
  doing: false,
  review: false,
  done: false,
  discarded: false,
}

/** Whether a card waits in Backlog or Todo (a column a later daemon added never does). */
export const waiting = (task: TaskView): boolean => WAITS[task.column as TaskColumn] ?? false

/** Whether a card is closed: accepted, or given up. */
export const closed = (task: TaskView): boolean =>
  task.column === 'done' || task.column === 'discarded'

/** Who holds a card, as its line shows them; null for one nobody held. */
export function ownerOf(task: TaskView): { readonly name: string; readonly past: boolean } | null {
  const past = waiting(task)
  if (past && task.worker === null) return null
  if (closed(task) && task.worker === null) return null
  return { name: task.worker ?? 'agent', past }
}

/** The card's last move. */
const lastMove = (task: TaskView): TaskStep | undefined =>
  task.steps.findLast((step) => step.to !== null)

/**
 * What the person said as they sent the card back to Todo, while it waits there: the move's own
 * words, or those localixd wrote as a step of the same moment just after it.
 */
export function sentBack(task: TaskView): string | null {
  const last = lastMove(task)
  if (task.column !== 'todo' || last?.by !== 'person' || last.to !== 'todo') return null
  if (last.text !== null) return last.text
  const after = task.steps.slice(task.steps.indexOf(last) + 1)
  return after.find((step) => step.at === last.at && step.by === 'person')?.text ?? null
}

/** Since when the card is where it is: its last move, else when it was made. */
export const since = (task: TaskView): number => lastMove(task)?.at ?? task.createdAt

/** A card's one quick action: its words, its glyph, and what it does. */
export type Quick =
  | { readonly label: string; readonly icon: IconName; readonly move: TaskColumn }
  | { readonly label: string; readonly icon: IconName; readonly act: 'unblock' | 'run' }

/** What takes a card to its chat: a run in a new one, or the chat it has. */
export const runWords = (task: TaskView): string =>
  task.chat === null ? 'Run in Chat' : 'Open Chat'

export function quickOf(task: TaskView): Quick | null {
  if (task.column === 'done') return { label: 'Reopen', icon: 'undo', move: 'todo' }
  if (task.column === 'backlog') return { label: 'Move to Todo', icon: 'arrow-right', move: 'todo' }
  if (task.blocked !== null) return { label: 'Unblock', icon: 'check', act: 'unblock' }
  if (task.column === 'todo') {
    return { label: runWords(task), icon: 'chat', act: 'run' }
  }
  return null
}

/** Who did a step, as its line says: the person is "You". */
export const byWords = (by: string): string => (by === 'person' ? 'You' : by)

/** What a step did, in words: "moved it to Review", or "wrote" for words alone. */
export const stepWords = (step: TaskStep): string =>
  step.to === null ? 'wrote' : `moved it to ${columnTitle(step.to)}`
