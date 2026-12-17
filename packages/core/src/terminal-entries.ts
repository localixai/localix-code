/**
 * The person's terminals as a list shows them: each one's folder, title, program in front and
 * the state its program said, read from `_ai.localix/terminals/list` and kept up to date by what
 * the daemon tells a connection that follows every terminal (`_ai.localix/terminals/follow`, sent
 * on each connection): its title, the folder its shell says, the process in front, the status
 * records, how it ended. A terminal heard of that the list lacks (opened since, on any device)
 * has the list asked again.
 */
import type {
  TerminalEntry as WireEntry,
  TerminalsFolderNotification,
  TerminalsForegroundNotification,
  TerminalStatus,
  TerminalsStatusNotification,
} from '@localix-ai/localixd-sdk'
import type { TerminalEntry, TerminalState } from '@localix-code/contracts'
import { TERMINAL_STATES, UNTOLD } from '@localix-code/contracts'

import type { Tx } from './tx.ts'
import { call, emit } from './tx.ts'
import { obj } from './wire.ts'

const STATES: readonly string[] = TERMINAL_STATES

/** How much a state wants the person, most last: what a list shows of a terminal. */
const WANTS: { readonly [S in TerminalState]: number } = {
  idle: 0,
  working: 1,
  done: 2,
  error: 3,
  blocked: 4,
}

/** The record that wants the person most, by its state. */
function stateOf(status: readonly TerminalStatus[] | undefined): TerminalState | null {
  let most: TerminalState | null = null
  for (const record of status ?? []) {
    if (!STATES.includes(record.state)) continue
    const state = record.state as TerminalState
    if (most === null || WANTS[state] > WANTS[most]) most = state
  }
  return most
}

/** A program by the name it was started as: its path and a login shell's dash left off. */
function programOf(argv: readonly string[] | undefined): string | null {
  const first = argv?.[0]
  if (first === undefined || first === '') return null
  return first.slice(first.lastIndexOf('/') + 1).replace(/^-/, '') || null
}

/** A title as kept: none for an empty one. */
export const titleOf = (title: string | undefined): string | null =>
  title === undefined || title === '' ? null : title

function entryOf(wire: WireEntry): TerminalEntry {
  return {
    id: wire.terminalId,
    cwd: wire.cwd,
    folder: wire.folder ?? wire.foreground?.cwd ?? null,
    title: titleOf(wire.title),
    program: programOf(wire.foreground?.argv),
    state: stateOf(wire.status),
    end: wire.exited
      ? { code: wire.exited.code ?? null, signal: wire.exited.signal ?? null }
      : null,
    cols: wire.cols,
    rows: wire.rows,
    told: UNTOLD,
  }
}

/** The rows of a `terminals/list` answer, as a list shows them. */
export const terminalEntries = (result: unknown): readonly TerminalEntry[] =>
  ((obj(result)?.['terminals'] ?? []) as readonly WireEntry[]).map(entryOf)

/** The list as the daemon answered it, each terminal keeping what it told the person here. */
export function onTerminalsListed(tx: Tx, result: unknown): void {
  const was = new Map((tx.state.view.terminals.list ?? []).map((entry) => [entry.id, entry.told]))
  const list = terminalEntries(result).map((entry) => {
    const told = was.get(entry.id)
    return told === undefined ? entry : { ...entry, told }
  })
  emit(tx, { op: 'terminals.list', list })
}

/** Whether a `terminals/list` is asked and not yet answered. */
const listing = (tx: Tx): boolean =>
  // Only a call on the person's terminals is a `list` action.
  Object.values(tx.state.calls.pending).some((tag) => 'action' in tag && tag.action === 'list')

/** The list asked again for a terminal it lacks, unless an answer is on its way. */
function relist(tx: Tx): void {
  if (!listing(tx)) call(tx, '_ai.localix/terminals/list', {}, { kind: 'term', action: 'list' })
}

/** One terminal's row changed as `change` says; the list told again only when it did change. */
export function changeEntry(
  tx: Tx,
  id: string,
  change: Partial<Pick<TerminalEntry, 'folder' | 'title' | 'program' | 'state' | 'end' | 'told'>>,
): void {
  const list = tx.state.view.terminals.list
  if (list === null) return
  const was = list.find((entry) => entry.id === id)
  if (was === undefined) return relist(tx)
  const keys = Object.keys(change) as (keyof typeof change)[]
  if (keys.every((key) => was[key] === change[key])) return
  const next = { ...was, ...change }
  emit(tx, { op: 'terminals.list', list: list.map((entry) => (entry.id === id ? next : entry)) })
}

export function onTerminalForeground(tx: Tx, params: TerminalsForegroundNotification): void {
  const { argv, cwd } = params.foreground
  changeEntry(tx, params.terminalId, {
    program: programOf(argv),
    ...(cwd === undefined ? {} : { folder: cwd }),
  })
}

export function onTerminalFolder(tx: Tx, params: TerminalsFolderNotification): void {
  if (params.folder !== undefined) changeEntry(tx, params.terminalId, { folder: params.folder })
}

export function onTerminalStatus(tx: Tx, params: TerminalsStatusNotification): void {
  changeEntry(tx, params.terminalId, { state: stateOf(params.status) })
}

/** A terminal that is gone (a client closed it): its row taken off the list, nothing of its end
 *  kept, so nothing says it ended. */
export function dropEntry(tx: Tx, id: string): void {
  const list = tx.state.view.terminals.list
  if (list === null || !list.some((entry) => entry.id === id)) return
  emit(tx, { op: 'terminals.list', list: list.filter((entry) => entry.id !== id) })
}
