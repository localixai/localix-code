/**
 * The person's terminals on the daemon (`_ai.localix/terminals/*`), whichever device opened them:
 * their list, asked as a host is about to show it, and the ones shown in the page's panes
 * (`terminal-panes.ts`), each viewed while a pane shows it. Their frames are folded by the view
 * into every pane that shows them; what the person types, scrolls and resizes in a pane goes back
 * to its terminal; its title and whether it reads a password are kept beside its screen. Showing
 * one sizes it to this device, since the device the person is at sizes the terminal, whichever
 * opened it. Hiding it stops viewing it here once no pane shows it; the program goes on. A
 * program that ends leaves its last screen with how it ended.
 */
import type {
  TerminalsExitedNotification,
  TerminalsFrameNotification,
  TerminalsSecretNotification,
  TerminalsTitleNotification,
} from '@localix-ai/localixd-sdk'
import type {
  CellSize,
  ShownTerminal,
  TerminalFindStep,
  TerminalKey,
} from '@localix-code/contracts'
import { blankScreen, MAIN_PANE, shownId } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import type { TermAction } from './state.ts'
import { without } from './state.ts'
import { onTerminalExited, onTerminalFrame } from './sign-in-terminal.ts'
import { changeEntry, dropEntry, titleOf } from './terminal-entries.ts'
import {
  dropTermFlow,
  onFrameSize,
  onResizeSettled,
  onScrollSettled,
  queueResize,
  queueScroll,
  resetTermFlow,
} from './terminal-flow.ts'
import {
  ask,
  clearPendingSize,
  failedWhy,
  FORBIDDEN,
  letGo,
  opening,
  panesOf,
  show,
  showing,
  shownOf,
  viewing,
} from './terminal-panes.ts'
import { typedIn } from './terminal-told.ts'
import { frameOf, keyOf } from './terminal-wire.ts'
import type { Tx } from './tx.ts'
import { emit, log } from './tx.ts'
import { obj, str } from './wire.ts'

export function listTerminals(tx: Tx): void {
  ask(tx, '_ai.localix/terminals/list', {}, { action: 'list' })
}

export function newTerminal(tx: Tx, pane: string, cwd: string, size: CellSize): void {
  const { cols, rows } = size
  letGo(tx, pane)
  const openSeq = tx.state.seq
  tx.state = {
    ...tx.state,
    seq: openSeq + 1,
    paneOpens: { ...tx.state.paneOpens, [pane]: openSeq },
  }
  show(tx, pane, { ...viewing(null, cols, rows), state: opening(tx) })
  const params = { source: { kind: 'shell' }, cwd, cols, rows }
  ask(tx, '_ai.localix/terminals/open', params, { action: 'open', pane, openSeq })
}

export function showTerminal(tx: Tx, pane: string, id: string, size: CellSize): void {
  const { cols, rows } = size
  if (shownId(shownOf(tx, pane)) === id) return resizeTerminal(tx, pane, cols, rows)
  // Viewed already in another pane: this pane takes its screen as it is, with no second attach.
  const elsewhere = showing(tx, id)[0]
  const there = elsewhere === undefined ? null : shownOf(tx, elsewhere)
  letGo(tx, pane)
  if (there !== null) return show(tx, pane, there)
  const listed = tx.state.view.terminals.list?.find((each) => each.id === id)
  show(tx, pane, { ...viewing(id, cols, rows), title: listed?.title ?? null })
  ask(tx, '_ai.localix/terminals/attach', { terminalId: id }, { action: 'attach', pane, id })
  queueResize(tx, { pane, id }, { cols, rows }, { fallback: { cols, rows }, force: true })
}

export function hideTerminal(tx: Tx, pane: string): void {
  letGo(tx, pane)
  listTerminals(tx)
}

/** Pane `pane`'s terminal while the daemon runs it for it, by its id. */
function runningIn(tx: Tx, pane: string): { readonly id: string; shown: ShownTerminal } | null {
  const shown = shownOf(tx, pane)
  return shown?.state.at === 'running' ? { id: shown.state.id, shown } : null
}

export function typeIntoTerminal(tx: Tx, pane: string, keys: readonly TerminalKey[]): void {
  const running = runningIn(tx, pane)
  if (running === null || keys.length === 0) return
  typedIn(tx, running.id)
  const events = keys.map(keyOf)
  ask(
    tx,
    '_ai.localix/terminals/input',
    { terminalId: running.id, events },
    { action: 'other', pane },
  )
}

function flushPendingSize(tx: Tx, pane: string): void {
  const pending = tx.state.panePendingSize[pane]
  if (pending === undefined) return
  tx.state = { ...tx.state, panePendingSize: without(tx.state.panePendingSize, pane) }
  resizeTerminal(tx, pane, pending.cols, pending.rows)
}

export function resizeTerminal(tx: Tx, pane: string, cols: number, rows: number): void {
  const shown = shownOf(tx, pane)
  if (shown === null) return
  if (shown.state.at === 'opening' || shown.state.at === 'recovering') {
    tx.state = {
      ...tx.state,
      panePendingSize: { ...tx.state.panePendingSize, [pane]: { cols, rows } },
    }
    return
  }
  if (shown.state.at !== 'running') return
  const { screen } = shown
  queueResize(
    tx,
    { pane, id: shown.state.id },
    { cols, rows },
    { fallback: { cols: screen.cols, rows: screen.rows } },
  )
}

export function scrollTerminal(tx: Tx, pane: string, by: number | null): void {
  const id = shownId(shownOf(tx, pane))
  if (id === null || by === 0) return
  queueScroll(tx, pane, id, by)
}

/** Settles an in-flight scroll or resize for `id`, flushing any coalesced work. */
export function onTermSettled(
  tx: Tx,
  action: TermAction,
  pane: string = MAIN_PANE,
  id?: string,
): void {
  if (id === undefined) return
  if (action === 'scroll') onScrollSettled(tx, pane, id)
  else if (action === 'resize') onResizeSettled(tx, pane, id)
}

/** A step of the find in pane `pane`'s terminal; the frames that follow carry where it stands. */
export function findInTerminal(tx: Tx, pane: string, step: TerminalFindStep): void {
  const id = shownId(shownOf(tx, pane))
  if (id === null) return
  ask(tx, '_ai.localix/terminals/find', { terminalId: id, find: step }, { action: 'other', pane })
}

export function closeTerminal(tx: Tx, id: string): void {
  for (const pane of showing(tx, id)) {
    show(tx, pane, null)
    tx.state = { ...tx.state, panePendingSize: without(tx.state.panePendingSize, pane) }
  }
  dropTermFlow(tx, id)
  ask(tx, '_ai.localix/terminals/close', { terminalId: id }, { action: 'other' })
  listTerminals(tx)
}

export function onTermOpened(
  tx: Tx,
  result: unknown,
  pane: string = MAIN_PANE,
  openSeq?: number,
): void {
  const id = str(obj(result), 'terminalId')
  const shown = shownOf(tx, pane)
  if (id === null) return log(tx, 'warn', 'a terminal came with no id')
  const currentSeq = tx.state.paneOpens[pane]
  if ((openSeq !== undefined && currentSeq !== openSeq) || shown?.state.at !== 'opening') {
    ask(tx, '_ai.localix/terminals/close', { terminalId: id }, { action: 'other' })
    return
  }
  tx.state = { ...tx.state, paneOpens: without(tx.state.paneOpens, pane) }
  show(tx, pane, { ...shown, state: { at: 'running', id } })
  flushPendingSize(tx, pane)
  listTerminals(tx)
}

export function onTermFailed(
  tx: Tx,
  tag: {
    readonly action: TermAction
    readonly pane?: string
    readonly id?: string
    readonly openSeq?: number
  },
  error: CallError,
): void {
  const pane = tag.pane ?? MAIN_PANE
  log(tx, 'warn', `a terminal's ${tag.action} failed: ${error.message}`)
  onTermSettled(tx, tag.action, pane, tag.id)
  if (tag.action === 'open') {
    if (tag.openSeq !== undefined && tx.state.paneOpens[pane] !== tag.openSeq) return
    tx.state = {
      ...tx.state,
      paneOpens: without(tx.state.paneOpens, pane),
      panePendingSize: without(tx.state.panePendingSize, pane),
    }
    const shown = shownOf(tx, pane)
    if (shown?.state.at === 'opening') {
      show(tx, pane, { ...shown, state: { at: 'failed', why: failedWhy(error) } })
    }
    return
  }
  if (tag.action !== 'attach') return
  const targets = tag.id !== undefined ? showing(tx, tag.id) : [pane]
  for (const each of targets) {
    const shown = shownOf(tx, each)
    if (shown === null || (tag.id !== undefined && shownId(shown) !== tag.id)) continue
    tx.state = { ...tx.state, panePendingSize: without(tx.state.panePendingSize, each) }
    if (shown.state.at === 'recovering') notReached(tx, each, shown, error)
    else show(tx, each, { ...shown, state: { at: 'failed', why: failedWhy(error) } })
  }
}

/**
 * A terminal not reached again after a drop: one this device may no longer use is said so, its
 * last screen cleared; any other is gone, so it ended while the device was away.
 */
function notReached(tx: Tx, pane: string, shown: ShownTerminal, error: CallError): void {
  if (error.code === FORBIDDEN) {
    const { cols, rows } = shown.screen
    const why = 'This device may no longer use this terminal.'
    const failed = { ...shown, screen: blankScreen(cols, rows), state: { at: 'failed', why } }
    return show(tx, pane, failed as ShownTerminal)
  }
  const id = shownId(shown) ?? ''
  show(tx, pane, { ...shown, state: { at: 'ended', id, end: { code: null, signal: null } } })
}

/** Whether a shown terminal is one the daemon runs for it: reached, or being reached again. */
const LIVE: { readonly [A in ShownTerminal['state']['at']]: boolean } = {
  opening: false,
  running: true,
  recovering: true,
  ended: false,
  failed: false,
}

/**
 * The connection is new: following and viewing were the old one's. Every terminal is followed
 * again and listed, so what one says off screen is heard. Each pane's terminal is attached to
 * again (once, however many panes show it), at the size it has (another device's viewing may
 * hold it), and takes keys once its whole frame comes; one still opening may or may not have
 * opened, and is not opened a second time.
 */
export function terminalsConnected(tx: Tx): void {
  resetTermFlow(tx)
  tx.state = { ...tx.state, paneOpens: {} }
  ask(tx, '_ai.localix/terminals/follow', {}, { action: 'follow' })
  listTerminals(tx)
  const attached = new Set<string>()
  for (const [pane, shown] of panesOf(tx)) {
    const id = shownId(shown)
    if (LIVE[shown.state.at] && id !== null) {
      show(tx, pane, { ...shown, state: { at: 'recovering', id } })
      if (!attached.has(id)) {
        ask(tx, '_ai.localix/terminals/attach', { terminalId: id }, { action: 'attach', pane, id })
      }
      attached.add(id)
    } else if (shown.state.at === 'opening') {
      clearPendingSize(tx, pane)
      const why = 'The connection went while the shell was starting; it may have started.'
      show(tx, pane, { ...shown, state: { at: 'failed', why } })
    }
  }
}

export function onAnyTerminalFrame(tx: Tx, params: TerminalsFrameNotification): void {
  const panes = showing(tx, params.terminalId)
  if (panes.length === 0) return onTerminalFrame(tx, params)
  const frame = frameOf(params)
  onFrameSize(tx, params.terminalId, { cols: frame.cols, rows: frame.rows })
  emit(tx, { op: 'terminal.frame', frame })
  // The whole screen after an attach again: the terminal is reached, and takes keys once more.
  // Read after the frame, so the screen it drew stays.
  for (const pane of panes) {
    const drawn = shownOf(tx, pane)
    if (drawn?.state.at === 'recovering' && frame.full) {
      show(tx, pane, { ...drawn, state: { at: 'running', id: drawn.state.id } })
      flushPendingSize(tx, pane)
    }
  }
}

export function onAnyTerminalExited(tx: Tx, params: TerminalsExitedNotification): void {
  // Closed by a client, the end was asked for: the terminal goes quietly, its pane let go, and
  // no end is recorded (its program's echo of the hang-up is not news).
  if (params.closed === true) {
    for (const pane of showing(tx, params.terminalId)) {
      show(tx, pane, null)
      clearPendingSize(tx, pane)
    }
    dropTermFlow(tx, params.terminalId)
    dropEntry(tx, params.terminalId)
    return onTerminalExited(tx, params)
  }
  const end = { code: params.code ?? null, signal: params.signal ?? null }
  changeEntry(tx, params.terminalId, { end })
  dropTermFlow(tx, params.terminalId)
  const live = showing(tx, params.terminalId).filter((pane) => {
    const shown = shownOf(tx, pane)
    return shown !== null && LIVE[shown.state.at]
  })
  if (live.length === 0) return onTerminalExited(tx, params)
  for (const pane of live) {
    clearPendingSize(tx, pane)
    const shown = shownOf(tx, pane)
    if (shown !== null)
      show(tx, pane, { ...shown, state: { at: 'ended', id: params.terminalId, end } })
  }
}

export function onTerminalTitle(tx: Tx, params: TerminalsTitleNotification): void {
  const title = titleOf(params.title)
  changeEntry(tx, params.terminalId, { title })
  for (const pane of showing(tx, params.terminalId)) {
    const shown = shownOf(tx, pane)
    if (shown !== null && shown.title !== title) show(tx, pane, { ...shown, title })
  }
}

export function onTerminalSecret(tx: Tx, params: TerminalsSecretNotification): void {
  for (const pane of showing(tx, params.terminalId)) {
    const shown = shownOf(tx, pane)
    if (shown !== null && shown.secret !== params.reading) {
      show(tx, pane, { ...shown, secret: params.reading })
    }
  }
}
