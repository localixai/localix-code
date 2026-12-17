/**
 * The panes the person's terminals show in (`TerminalsView.panes`): each pane its own terminal,
 * attach, frames, size and view of its history. One terminal may show in two panes; it is viewed
 * here (attached) while any pane shows it, and let go of on the daemon once none does. A call on a
 * pane's terminal carries the pane, so its answer is read for that pane.
 */
import type { ShownTerminal } from '@localix-code/contracts'
import { MAIN_PANE, shownId } from '@localix-code/contracts'

import type { TermAction } from './state.ts'
import type { Tx } from './tx.ts'
import { call, emit } from './tx.ts'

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
}

/** A call on a terminal, its answer read for the pane it names. */
export function ask(tx: Tx, method: string, params: object, on: For): void {
  call(tx, method as never, params as never, {
    kind: 'term',
    action: on.action,
    pane: on.pane ?? MAIN_PANE,
    ...(on.id === undefined ? {} : { id: on.id }),
  })
}

/** Pane `pane` shows nothing now: its terminal is let go of on the daemon unless another shows it. */
export function letGo(tx: Tx, pane: string): void {
  const id = shownId(shownOf(tx, pane))
  if (shownOf(tx, pane) !== null) show(tx, pane, null)
  if (id !== null && showing(tx, id).length === 0) {
    ask(tx, '_ai.localix/terminals/detach', { terminalId: id }, { action: 'other', pane })
  }
}
