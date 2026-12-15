/**
 * The tasks in the core (TERM-118 E6): the parts the rest of the core calls. The answers to the
 * tasks' calls, their intents and the daemon's two notes are each spread into the core's own
 * tables; the connection's start and end call `tasksConnected` and `tasksLost`.
 */
import type { TaskIntent } from '@localix-code/contracts'

import type { Answers } from '../answers.ts'
import type { Tx } from '../tx.ts'
import { follow, onListed, onListFailed, unfollow } from './list.ts'
import { CHANGES, onChanged, onChangeFailed } from './mutations.ts'
import { closeTask, openTask, openTaskChat, openTaskResource } from './open.ts'
import { onProjectChanged, onSince, onSinceFailed, onWorkChanged, onWorkDeleted } from './sync.ts'
import { BOARD_ACTS } from './board.ts'

export { NO_TASKS } from './state.ts'
export { resetTasks, tasksConnected, tasksLost } from './sync.ts'

export const TASK_ANSWERS: Pick<Answers, 'workList' | 'workSince' | 'workChange'> = {
  workList: { ok: onListed, fail: onListFailed },
  workSince: {
    ok: (tx, _tag, result) => onSince(tx, result),
    fail: (tx, _tag, error) => onSinceFailed(tx, error),
  },
  workChange: { ok: onChanged, fail: onChangeFailed },
}

export const TASK_NOTES = {
  '_ai.localix/work/changed': onWorkChanged,
  '_ai.localix/work/deleted': onWorkDeleted,
  '_ai.localix/work/projectChanged': onProjectChanged,
} as const

const ACTS: {
  readonly [T in TaskIntent['type']]: (tx: Tx, intent: Extract<TaskIntent, { type: T }>) => void
} = {
  'tasks.follow': (tx, intent) => follow(tx, intent.root, intent.shelf),
  'tasks.unfollow': (tx, intent) => unfollow(tx, intent.root, intent.shelf),
  'task.open': (tx, intent) => openTask(tx, intent.task),
  'task.close': (tx) => closeTask(tx),
  'task.openChat': (tx, intent) => openTaskChat(tx, intent.task),
  'task.openResource': (tx, intent) => openTaskResource(tx, intent.task, intent.link, intent.size),
  ...CHANGES,
  ...BOARD_ACTS,
}

export function onTaskIntent(tx: Tx, intent: TaskIntent): void {
  const act = ACTS[intent.type] as (tx: Tx, intent: TaskIntent) => void
  act(tx, intent)
}
