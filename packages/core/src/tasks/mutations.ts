/**
 * The changes a page makes to the tasks (TERM-118 E6.1): each is sent with the operation id the
 * page made and, but for a make, at the revision the view holds, so a change that meets another
 * is refused (`-32013`) with the task as it is now, which is shown. Nothing is sent again by
 * itself: a change whose answer the connection lost is marked unsure, and the person sends it
 * again as it was (`task.retry`), which the daemon's receipt or the revision keeps from being made
 * twice; a make is not offered again (`state.ts`, `SAFE_AGAIN`).
 */
import type { PendingState, TaskIntent } from '@localix-code/contracts'
import { ANSWERED_KEPT } from '@localix-code/contracts'

import type { CallError } from '../link.ts'
import type { Tx } from '../tx.ts'
import { call } from '../tx.ts'
import { child, obj, str } from '../wire.ts'
import { taskOf } from './read.ts'
import { resourceOf } from './resources.ts'
import type { ChangeTag, QueuedChange, WorkCall } from './types.ts'
import { heldTask, SAFE_AGAIN, setTasks, showStatus, take } from './state.ts'
import { forgetEntry, takeOne } from './sync.ts'

/** The daemon's code for a change at a revision that is no longer the task's. */
const CONFLICT = -32013

/** Every change this client makes is the person's: localixd writes who in the task's steps. */
const PERSON = { kind: 'person' } as const

function problem(tx: Tx, said: string | null, refused: string | null = null): void {
  setTasks(tx, { problem: said, refused })
}

const SENDERS: {
  readonly [M in WorkCall['method']]: (
    tx: Tx,
    params: Extract<WorkCall, { method: M }>['params'],
    tag: ChangeTag,
  ) => void
} = {
  '_ai.localix/work/create': (tx, params, tag) => call(tx, '_ai.localix/work/create', params, tag),
  '_ai.localix/work/update': (tx, params, tag) => call(tx, '_ai.localix/work/update', params, tag),
  '_ai.localix/work/delete': (tx, params, tag) => call(tx, '_ai.localix/work/delete', params, tag),
  '_ai.localix/work/limit': (tx, params, tag) => call(tx, '_ai.localix/work/limit', params, tag),
}

/** Whether a change may be sent again: only once its answer was lost, never while it waits. */
const RESENDABLE: { readonly [S in PendingState]: boolean } = { sent: false, unsure: true }

export function send(tx: Tx, operation: string, task: string | null, work: WorkCall): void {
  if (!tx.state.conn.greeted) {
    problem(tx, 'Not connected to the machine; the change was not sent.', operation)
    return showStatus(tx)
  }
  const sent = { ...tx.state.tasks.sent, [operation]: { call: work, task, state: 'sent' as const } }
  setTasks(tx, { sent, problem: null, refused: null })
  const tag: ChangeTag = { kind: 'workChange', operation }
  // A member's method and params agree by `WorkCall`; its sender is read by that method.
  const sender = SENDERS[work.method] as (
    tx: Tx,
    params: WorkCall['params'],
    tag: ChangeTag,
  ) => void
  sender(tx, work.params, tag)
  showStatus(tx)
}

export function gone(tx: Tx): void {
  problem(tx, 'That task is no longer here.')
  showStatus(tx)
}

type Change = QueuedChange['change']

/** Whether a change of task `id` is on its way: the next waits for its answer and revision. */
const inFlight = (tx: Tx, id: string): boolean =>
  Object.values(tx.state.tasks.sent).some((sent) => sent.task === id && !RESENDABLE[sent.state])

function setQueue(tx: Tx, id: string, list: readonly QueuedChange[]): void {
  const { [id]: _was, ...rest } = tx.state.tasks.queued
  setTasks(tx, { queued: list.length === 0 ? rest : { ...rest, [id]: list } })
}

/** The change held back for task `id`, sent now that the one before it was answered. */
function sendNext(tx: Tx, id: string | null): void {
  const [next, ...rest] = id === null ? [] : (tx.state.tasks.queued[id] ?? [])
  if (id === null || next === undefined) return
  setQueue(tx, id, rest)
  update(tx, next.operation, id, next.change)
}

/**
 * A change of a task the view holds, at the revision it holds, as the person's; held back while
 * another change of it is on its way.
 */
export function update(tx: Tx, operation: string, id: string, change: Change): void {
  if (inFlight(tx, id)) {
    return setQueue(tx, id, [...(tx.state.tasks.queued[id] ?? []), { operation, change }])
  }
  const held = heldTask(tx, id)
  if (held === undefined) return gone(tx)
  const params = {
    operationId: operation,
    workId: id,
    revision: held.revision,
    ...change,
    actor: PERSON,
  }
  send(tx, operation, id, { method: '_ai.localix/work/update', params })
}

type Acts = {
  readonly [T in TaskIntent['type']]?: (tx: Tx, intent: Extract<TaskIntent, { type: T }>) => void
}

export const CHANGES = {
  'task.create': (tx, intent) => {
    const params = {
      operationId: intent.operation,
      root: intent.root,
      title: intent.title,
      ...(intent.chat === null ? {} : { sessionId: intent.chat }),
      ...(intent.column === null ? {} : { column: intent.column }),
      actor: PERSON,
    }
    send(tx, intent.operation, null, { method: '_ai.localix/work/create', params })
  },
  'task.rename': (tx, intent) => update(tx, intent.operation, intent.task, { title: intent.title }),
  'task.archive': (tx, intent) =>
    update(tx, intent.operation, intent.task, { archived: intent.archived }),
  'task.chat': (tx, intent) =>
    update(
      tx,
      intent.operation,
      intent.task,
      intent.chat === null ? { detachChat: true } : { sessionId: intent.chat },
    ),
  // The daemon takes neither list empty: one with nothing is left out, and both empty is no change.
  'task.link': (tx, intent) => {
    if (intent.add.length === 0 && intent.remove.length === 0) return
    update(tx, intent.operation, intent.task, {
      ...(intent.add.length === 0 ? {} : { addResources: intent.add.map(resourceOf) }),
      ...(intent.remove.length === 0 ? {} : { removeResources: intent.remove.map(resourceOf) }),
    })
  },
  'task.delete': (tx, intent) => {
    const held = heldTask(tx, intent.task)
    if (held === undefined) return gone(tx)
    const params = {
      operationId: intent.operation,
      workId: held.id,
      revision: held.revision,
      actor: PERSON,
    }
    send(tx, intent.operation, held.id, { method: '_ai.localix/work/delete', params })
  },
  'task.retry': (tx, intent) => {
    const sent = tx.state.tasks.sent[intent.operation]
    if (sent === undefined || !RESENDABLE[sent.state] || !SAFE_AGAIN[sent.call.method]) return
    send(tx, intent.operation, sent.task, sent.call)
  },
  'task.dismiss': (tx, intent) => {
    settle(tx, intent.operation)
    showStatus(tx)
  },
} satisfies Acts

/** The change let go; the task it changed, if any. */
function settle(tx: Tx, operation: string): string | null {
  const { [operation]: done, ...sent } = tx.state.tasks.sent
  setTasks(tx, { sent })
  return done?.task ?? null
}

/** The change made: the task as it is now (or the task gone) shown. */
export function onChanged(tx: Tx, tag: ChangeTag, result: unknown): void {
  const answer = obj(result)
  const task = taskOf(child(answer, 'work'))
  if (task !== null) take(tx, task)
  takeOne(tx, child(answer, 'project'))
  const removed = child(answer, 'deleted')
  if (removed !== null) forgetEntry(tx, removed)
  const of = settle(tx, tag.operation)
  const answered = [...tx.state.tasks.answered, tag.operation].slice(-ANSWERED_KEPT)
  setTasks(tx, { answered })
  sendNext(tx, of)
  showStatus(tx)
}

/**
 * The change refused: a meeting with another shows the task as it is now; any other is said, by
 * the daemon's reason where it gave one (a worker past the Doing limit). Either way the page that
 * sent it is told which (`refused`), so what the person wrote for it stays in its field.
 */
export function onChangeFailed(tx: Tx, tag: ChangeTag, error: CallError): void {
  const of = settle(tx, tag.operation)
  const data = obj(error.data)
  const now = taskOf(child(data, 'work'))
  if (error.code === CONFLICT && now !== null) {
    take(tx, now)
    problem(tx, 'The task was changed elsewhere; it shows as it is now.', tag.operation)
  } else {
    const why = str(data, 'reason') ?? error.message
    problem(tx, `The task could not be changed: ${why}`, tag.operation)
  }
  sendNext(tx, of)
  showStatus(tx)
}
