/**
 * What the person does on the board, as intents to the core (`task.*`), each with an operation id
 * the board made and returns, so a field that sent words can tell its own change's end: add, move
 * (accept, discard, reopen), send back, comment, write the note, rename, unblock, remove, run in a
 * chat, and the Doing limit. The core sends each as the person's at the revision it holds.
 */
import type { TaskColumn, TaskIntent, TaskView } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import { operationOf } from './lanes.ts'
import { runInChat } from './run-chat.ts'

export interface BoardActs {
  readonly add: (title: string) => string
  readonly move: (task: TaskView, column: TaskColumn, before?: string | null) => string
  readonly sendBack: (task: TaskView, text: string) => string
  readonly comment: (task: TaskView, text: string) => string
  readonly note: (task: TaskView, note: string) => string
  readonly rename: (task: TaskView, title: string) => string
  readonly unblock: (task: TaskView) => string
  readonly remove: (task: TaskView) => string
  readonly run: (task: TaskView) => void
  readonly limit: (doing: number) => string
}

/** The acts on `folder`'s board; `moving` hears the column each card goes into. */
export function boardActs(
  store: PageStore,
  folder: string,
  moving: (column: TaskColumn) => void,
): BoardActs {
  const post = (make: (operation: string) => TaskIntent): string => {
    const operation = operationOf()
    store.host.post(make(operation))
    return operation
  }
  const move: BoardActs['move'] = (task, column, before = null) => {
    moving(column)
    return post((operation) => ({
      type: 'task.move',
      operation,
      task: task.id,
      column,
      before,
    }))
  }
  return {
    add: (title) =>
      post((operation) => ({
        type: 'task.create',
        operation,
        root: folder,
        title,
        chat: null,
        column: null,
      })),
    move,
    sendBack: (task, text) => {
      moving('todo')
      return post((operation) => ({ type: 'task.sendBack', operation, task: task.id, text }))
    },
    comment: (task, text) =>
      post((operation) => ({ type: 'task.comment', operation, task: task.id, text })),
    note: (task, note) =>
      post((operation) => ({ type: 'task.note', operation, task: task.id, note })),
    rename: (task, title) =>
      post((operation) => ({ type: 'task.rename', operation, task: task.id, title })),
    unblock: (task) => post((operation) => ({ type: 'task.unblock', operation, task: task.id })),
    remove: (task) => post((operation) => ({ type: 'task.delete', operation, task: task.id })),
    run: (task) => runInChat(store, task, folder, () => move(task, 'doing')),
    limit: (doing) => post((operation) => ({ type: 'task.limit', operation, root: folder, doing })),
  }
}
