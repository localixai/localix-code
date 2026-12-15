/**
 * The task open as the place of work (TERM-118 E6.3), on the mechanisms the core already has: its
 * project becomes the workspace's folder (the host's, by the `folder` effect, on the same
 * connection), its chat is any session opened (resumed once, its questions shown, none answered
 * here), its terminal is any terminal shown (attached as it runs, never started). A file or a
 * branch the page reads itself through the runtime's reader; the core only says which is open.
 * Nothing is started or read ahead, and every open, close and change of the thing open takes a
 * new epoch, so a read begun before is known late and let go.
 */
import type { CellSize, TaskLink, TaskView } from '@localix-code/contracts'
import { MAIN_PANE } from '@localix-code/contracts'

import { openSession } from '../open.ts'
import { showTerminal } from '../person-terminals.ts'
import type { Tx } from '../tx.ts'
import { effect } from '../tx.ts'
import { heldTask, linksTo, setTasks, showStatus } from './state.ts'

/** A terminal's size when the page gives none: the size every terminal starts at. */
const DEFAULT_CELLS: CellSize = { cols: 80, rows: 24 }

/** What opening a link does in the core beyond marking it open. */
const OPEN_LINK: {
  readonly [K in TaskLink['kind']]: (
    tx: Tx,
    link: Extract<TaskLink, { kind: K }>,
    size: CellSize,
  ) => void
} = {
  file: () => undefined,
  gitBranch: () => undefined,
  terminal: (tx, link, size) => showTerminal(tx, MAIN_PANE, link.terminal, size),
}

function said(tx: Tx, problem: string): void {
  setTasks(tx, { problem })
  showStatus(tx)
}

/** The task held, or why it is not; the open task's own record of it. */
function held(tx: Tx, id: string): TaskView | null {
  const task = heldTask(tx, id)
  if (task === undefined) said(tx, 'That task is no longer here.')
  return task ?? null
}

/** Opens `task` unless it is the one open already. */
function opening(tx: Tx, task: TaskView): void {
  if (tx.state.tasks.opened?.task === task.id) return
  const epoch = tx.state.tasks.epoch + 1
  setTasks(tx, { opened: { task: task.id, epoch, resource: null }, epoch, problem: null })
  const folders = tx.state.view.workspace.folders
  if (folders.length !== 1 || folders[0]?.path !== task.root) {
    effect(tx, { kind: 'folder', folder: task.root })
  }
}

export function openTask(tx: Tx, id: string): void {
  const task = held(tx, id)
  if (task === null) return
  opening(tx, task)
  showStatus(tx)
}

/** Closed: the place of work is none; its chat and terminals go on as they were. */
export function closeTask(tx: Tx): void {
  if (tx.state.tasks.opened === null) return
  setTasks(tx, { opened: null, epoch: tx.state.tasks.epoch + 1 })
  showStatus(tx)
}

export function openTaskChat(tx: Tx, id: string): void {
  const task = held(tx, id)
  if (task === null) return
  if (task.chat === null) return said(tx, 'This task has no chat.')
  opening(tx, task)
  openSession(tx, task.chat, task.root)
  showStatus(tx)
}

export function openTaskResource(tx: Tx, id: string, link: TaskLink, size: CellSize | null): void {
  const task = held(tx, id)
  if (task === null) return
  if (!linksTo(task, link)) return said(tx, 'That link is no longer part of the task.')
  opening(tx, task)
  const epoch = tx.state.tasks.epoch + 1
  setTasks(tx, { opened: { task: task.id, epoch, resource: link }, epoch })
  const open = OPEN_LINK[link.kind] as (tx: Tx, link: TaskLink, size: CellSize) => void
  open(tx, link, size ?? DEFAULT_CELLS)
  showStatus(tx)
}
