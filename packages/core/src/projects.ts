/**
 * The projects, kept by localixd for every client of it: the list is asked once the daemon is
 * ready (`_ai.localix/projects/list`) and followed as any client changes it
 * (`_ai.localix/projects/changed`); a pin or a forget from a page is sent and its answer is the
 * list that stays. The workspace's folders are held open on this connection
 * (`_ai.localix/projects/open`, `close`), so the daemon keeps them warm: a folder the host
 * reports is opened, one it no longer reports is closed by the root the daemon answered.
 */
import type { CoreIntent, ProjectRow } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import { bool, list, obj, str, time } from './wire.ts'

/** A project as the daemon wrote it; one missing a field it always sends is skipped. */
function row(from: unknown): ProjectRow | null {
  const project = obj(from)
  const path = str(project, 'path')
  const openedAt = time(project, 'openedAt')
  if (path === null || openedAt === null) return null
  return {
    path,
    name: str(project, 'name') ?? path,
    pinned: bool(project, 'pinned') ?? false,
    openedAt,
    repo: bool(project, 'repo') ?? false,
  }
}

/** The list in a result or a notification, in the daemon's order. */
const listed = (payload: unknown): readonly ProjectRow[] =>
  list(obj(payload), 'projects').flatMap((entry) => {
    const read = row(entry)
    return read === null ? [] : [read]
  })

function show(tx: Tx, projects: readonly ProjectRow[]): void {
  emit(tx, { op: 'projects', projects })
}

export function askProjects(tx: Tx): void {
  call(tx, '_ai.localix/projects/list', {}, { kind: 'projects' })
}

export function onProjects(tx: Tx, payload: unknown): void {
  show(tx, listed(payload))
}

/** The list not read: said; it is asked again at the next link. */
export function onProjectsFailed(tx: Tx, error: CallError): void {
  log(tx, 'warn', `the projects could not be read: ${error.message}`)
}

/** A pin or a forget refused: said, and the list asked again so the page shows what is kept. */
export function onProjectFailed(tx: Tx, error: CallError): void {
  log(tx, 'warn', `the project could not be changed: ${error.message}`)
  askProjects(tx)
}

/** A forget shows at once; the daemon's answer is the list that stays. */
export function onForgetIntent(
  tx: Tx,
  intent: Extract<CoreIntent, { readonly type: 'project.forget' }>,
): void {
  show(
    tx,
    tx.state.view.projects.filter((project) => project.path !== intent.path),
  )
  call(tx, '_ai.localix/projects/forget', { path: intent.path }, { kind: 'project' })
}

/** A pin waits for the daemon's answer: where it puts the project is its own order. */
export function onPinIntent(
  tx: Tx,
  intent: Extract<CoreIntent, { readonly type: 'project.pin' }>,
): void {
  call(
    tx,
    '_ai.localix/projects/pin',
    { path: intent.path, pinned: intent.pinned },
    { kind: 'project' },
  )
}

/** Whether a folder other than `folder` holds `root` open. */
const heldElsewhere = (
  held: Readonly<Record<string, string | null>>,
  folder: string,
  root: string,
) => Object.entries(held).some(([other, its]) => other !== folder && its === root)

function close(tx: Tx, root: string): void {
  call(tx, '_ai.localix/projects/close', { path: root }, { kind: 'projectClose' })
}

/**
 * Hold open the workspace's folders, no other: each new one opened, each gone closed. Nothing
 * before the daemon is ready; the link that greets it starts from none held.
 */
export function holdFolders(tx: Tx): void {
  if (!tx.state.conn.greeted) return
  const wanted = new Set(tx.state.view.workspace.folders.map((folder) => folder.path))
  const held = { ...tx.state.held }
  for (const folder of wanted) {
    if (folder in held) continue
    held[folder] = null
    call(tx, '_ai.localix/projects/open', { path: folder }, { kind: 'projectOpen', folder })
  }
  for (const [folder, root] of Object.entries(tx.state.held)) {
    if (wanted.has(folder)) continue
    delete held[folder]
    if (root !== null && !heldElsewhere(held, folder, root)) close(tx, root)
  }
  tx.state = { ...tx.state, held }
}

/** A folder opened: its root kept, or closed at once when the folder went while it was asked. */
export function onOpened(tx: Tx, folder: string, payload: unknown): void {
  const root = row(obj(payload)?.['project'])?.path ?? null
  if (root === null) return
  if (folder in tx.state.held) {
    tx.state = { ...tx.state, held: { ...tx.state.held, [folder]: root } }
  } else if (!heldElsewhere(tx.state.held, folder, root)) {
    close(tx, root)
  }
}

/** A folder not opened (not there, or not this device's): said; the chat works without warmth. */
export function onOpenFailed(tx: Tx, folder: string, error: CallError): void {
  log(tx, 'info', `the project ${folder} was not opened: ${error.message}`)
}
