/**
 * The person's terminals as a list shows them: each one's folder, title, program in front and
 * the state its program said, read from `_ai.localix/terminals/list` and kept up to date by what
 * the daemon tells a connection that views a terminal (its title, the folder its shell says, the
 * process in front, the status records). A terminal not viewed here is told nothing: its row is
 * as the last list said, and the list is asked again as a host is about to show it.
 */
import type {
  TerminalEntry as WireEntry,
  TerminalsFolderNotification,
  TerminalsForegroundNotification,
  TerminalStatus,
  TerminalsStatusNotification,
} from '@localix-ai/localixd-sdk'
import type { TerminalEntry, TerminalState } from '@localix-code/contracts'
import { TERMINAL_STATES } from '@localix-code/contracts'

import type { Tx } from './tx.ts'
import { emit } from './tx.ts'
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
  }
}

/** The rows of a `terminals/list` answer, as a list shows them. */
export const terminalEntries = (result: unknown): readonly TerminalEntry[] =>
  ((obj(result)?.['terminals'] ?? []) as readonly WireEntry[]).map(entryOf)

export function onTerminalsListed(tx: Tx, result: unknown): void {
  emit(tx, { op: 'terminals.list', list: terminalEntries(result) })
}

/** One terminal's row changed as `change` says; the list told again only when it did change. */
export function changeEntry(
  tx: Tx,
  id: string,
  change: Partial<Pick<TerminalEntry, 'folder' | 'title' | 'program' | 'state'>>,
): void {
  const list = tx.state.view.terminals.list
  const was = list?.find((entry) => entry.id === id)
  if (list === null || was === undefined) return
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
