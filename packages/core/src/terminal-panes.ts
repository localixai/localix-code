/**
 * The panes the person's terminals show in (`TerminalsView.panes`): each pane its own terminal,
 * attach, frames, size and view of its history. One terminal may show in two panes; it is viewed
 * here (attached) while any pane shows it, and let go of on the daemon once none does. A call on a
 * pane's terminal carries the pane, so its answer is read for that pane.
 */
import type { ShownTerminal } from '@localix-code/contracts'
import { blankScreen, MAIN_PANE, shownId } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import type { TermAction } from './state.ts'
import { without } from './state.ts'
import type { Tx } from './tx.ts'
import { call, emit } from './tx.ts'
import { num, obj, str } from './wire.ts'

/** The capability a shell needs of the device's grant. */
const SHELL = 'terminals.shell'

/** The daemon's code for a device whose grant does not reach the terminal. */
export const FORBIDDEN = -32003

/** The daemon's code for an open past the terminals that may run at once (`TerminalsFull`). */
const TERMINALS_FULL = -32015

const NOT_GIVEN: Readonly<Record<string, string>> = {
  denied: 'The machine’s owner said no to a terminal for this device.',
  'nobody-to-ask':
    'A terminal needs a yes on the machine: open Localix Code there, then try again.',
  timeout: 'Nobody on the machine answered in time. Open Localix Code there, then try again.',
}

/** As many terminals run as may run: how many, and what to do. */
function full(most: number | null): string {
  const running =
    most === null
      ? 'Every terminal this computer allows is running.'
      : `${most} terminals are running, as many as this computer allows.`
  return `${running} Close one, then try again.`
}

/** Words the daemon gave, begun as a sentence; none when it gave none. */
const sentence = (text: string | null): string | null =>
  text === null || text === '' ? null : text.charAt(0).toUpperCase() + text.slice(1)

/**
 * Why a terminal call failed, in words a person acts on: a grant's refusal said as the machine's
 * owner would, the terminals that may run all running said with what to do, else the reason the
 * daemon gave (an older daemon gives that limit as an internal error with its reason), else the
 * error's own message. Never the wire's bare "Internal error" where a reason came with it.
 */
export function failedWhy(error: CallError): string {
  const data = obj(error.data)
  if (error.code === FORBIDDEN) return NOT_GIVEN[str(data, 'reason') ?? ''] ?? error.message
  if (error.code === TERMINALS_FULL) return full(num(data, 'most'))
  return sentence(str(data, 'reason')) ?? error.message
}

/** A shell being opened: `asked` where the grant leaves it to the machine's owner. */
export const opening = (tx: Tx): ShownTerminal['state'] =>
  tx.state.view.connection.asked?.includes(SHELL) === true
    ? { at: 'opening', asked: true }
    : { at: 'opening' }

export function viewing(id: string | null, cols: number, rows: number): ShownTerminal {
  return {
    state: id === null ? { at: 'opening' } : { at: 'running', id },
    screen: blankScreen(cols, rows),
    title: null,
    back: 0,
    history: 0,
    secret: false,
    mouse: false,
  }
}

export function clearPendingSize(tx: Tx, pane: string): void {
  if (tx.state.panePendingSize[pane] !== undefined) {
    tx.state = { ...tx.state, panePendingSize: without(tx.state.panePendingSize, pane) }
  }
}

/** The pane an intent names; none: the main pane. */
export const paneOf = (pane: string | null | undefined): string => pane ?? MAIN_PANE

/** What pane `pane` shows, or none. */
export const shownOf = (tx: Tx, pane: string): ShownTerminal | null =>
  tx.state.view.terminals.panes[pane] ?? null

/** Every pane with what it shows. */
export const panesOf = (tx: Tx): readonly (readonly [string, ShownTerminal])[] =>
  Object.entries(tx.state.view.terminals.panes)

/** The panes that show terminal `id`. */
export const showing = (tx: Tx, id: string): readonly string[] =>
  panesOf(tx).flatMap(([pane, shown]) => (shownId(shown) === id ? [pane] : []))

export function show(tx: Tx, pane: string, shown: ShownTerminal | null): void {
  emit(tx, { op: 'terminal.shown', pane, shown })
}

/** What a call on a terminal is for: its action, its pane (the main), and its terminal id. */
export interface For {
  readonly action: TermAction
  readonly pane?: string
  readonly id?: string
  readonly openSeq?: number
}

/** A call on a terminal, its answer read for the pane it names. */
export function ask(tx: Tx, method: string, params: object, on: For): void {
  call(tx, method as never, params as never, {
    kind: 'term',
    action: on.action,
    pane: on.pane ?? MAIN_PANE,
    ...(on.id === undefined ? {} : { id: on.id }),
    ...(on.openSeq === undefined ? {} : { openSeq: on.openSeq }),
  })
}

/** Pane `pane` shows nothing now: its terminal is let go of on the daemon unless another shows it. */
export function letGo(tx: Tx, pane: string): void {
  const id = shownId(shownOf(tx, pane))
  if (shownOf(tx, pane) !== null) show(tx, pane, null)
  if (tx.state.paneOpens[pane] !== undefined || tx.state.panePendingSize[pane] !== undefined) {
    tx.state = {
      ...tx.state,
      paneOpens: without(tx.state.paneOpens, pane),
      panePendingSize: without(tx.state.panePendingSize, pane),
    }
  }
  if (id !== null && showing(tx, id).length === 0) {
    if (tx.state.termFlow[id] !== undefined) {
      tx.state = { ...tx.state, termFlow: without(tx.state.termFlow, id) }
    }
    ask(tx, '_ai.localix/terminals/detach', { terminalId: id }, { action: 'other', pane })
  }
}
