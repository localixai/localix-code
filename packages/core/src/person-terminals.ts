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
import { ask, letGo, panesOf, show, showing, shownOf } from './terminal-panes.ts'
import { typedIn } from './terminal-told.ts'
import { frameOf, keyOf } from './terminal-wire.ts'
import type { Tx } from './tx.ts'
import { emit, log } from './tx.ts'
import { obj, str } from './wire.ts'

/** The capability a shell needs of the device's grant. */
const SHELL = 'terminals.shell'

/** A shell being opened: `asked` where the grant leaves it to the machine's owner, who is asked
 *  on the machine as the call waits. */
const opening = (tx: Tx): ShownTerminal['state'] =>
  tx.state.view.connection.asked?.includes(SHELL) === true
    ? { at: 'opening', asked: true }
    : { at: 'opening' }

function viewing(id: string | null, cols: number, rows: number): ShownTerminal {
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

export function listTerminals(tx: Tx): void {
  ask(tx, '_ai.localix/terminals/list', {}, { action: 'list' })
}

export function newTerminal(tx: Tx, pane: string, cwd: string, size: CellSize): void {
  const { cols, rows } = size
  letGo(tx, pane)
  show(tx, pane, { ...viewing(null, cols, rows), state: opening(tx) })
  const params = { source: { kind: 'shell' }, cwd, cols, rows }
  ask(tx, '_ai.localix/terminals/open', params, { action: 'open', pane })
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
  const id = shownId(shownOf(tx, pane))
  letGo(tx, pane)
  if (id !== null && showing(tx, id).length === 0) dropTermFlow(tx, id)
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

export function resizeTerminal(tx: Tx, pane: string, cols: number, rows: number): void {
  const running = runningIn(tx, pane)
  if (running === null) return
  const { screen } = running.shown
  queueResize(
    tx,
    { pane, id: running.id },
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
  for (const pane of showing(tx, id)) show(tx, pane, null)
  dropTermFlow(tx, id)
  ask(tx, '_ai.localix/terminals/close', { terminalId: id }, { action: 'other' })
  listTerminals(tx)
}

export function onTermOpened(tx: Tx, result: unknown, pane: string = MAIN_PANE): void {
  const id = str(obj(result), 'terminalId')
  const shown = shownOf(tx, pane)
  if (id === null) return log(tx, 'warn', 'a terminal came with no id')
  if (shown?.state.at !== 'opening') {
    ask(tx, '_ai.localix/terminals/close', { terminalId: id }, { action: 'other' })
    return
  }
  show(tx, pane, { ...shown, state: { at: 'running', id } })
  listTerminals(tx)
}

/** The daemon's code for a device whose grant does not reach the terminal. */
const FORBIDDEN = -32003

/**
 * A shell the machine's owner was asked for and did not give, by the refusal's reason
 * (`AccessRefusal`): said for a person, who answers on the machine itself (the app there asks
 * them), never with a command. Any other refusal keeps localixd's words.
 */
const NOT_GIVEN: Readonly<Record<string, string>> = {
  denied: 'The machine’s owner said no to a terminal for this device.',
  'nobody-to-ask':
    'A terminal needs a yes on the machine: open Localix Code there, then try again.',
  timeout: 'Nobody on the machine answered in time. Open Localix Code there, then try again.',
}

const failedWhy = (error: CallError): string =>
  (error.code === FORBIDDEN ? NOT_GIVEN[str(obj(error.data), 'reason') ?? ''] : undefined) ??
  error.message

export function onTermFailed(
  tx: Tx,
  tag: { readonly action: TermAction; readonly pane?: string; readonly id?: string },
  error: CallError,
): void {
  const pane = tag.pane ?? MAIN_PANE
  log(tx, 'warn', `a terminal's ${tag.action} failed: ${error.message}`)
  onTermSettled(tx, tag.action, pane, tag.id)
  const shown = shownOf(tx, pane)
  if (shown === null) return
  if (tag.action === 'attach' && shown.state.at === 'recovering') {
    return notReached(tx, pane, shown, error)
  }
  const lost = (tag.action === 'open' && shown.state.at === 'opening') || tag.action === 'attach'
  if (lost) show(tx, pane, { ...shown, state: { at: 'failed', why: failedWhy(error) } })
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
  ask(tx, '_ai.localix/terminals/follow', {}, { action: 'follow' })
  listTerminals(tx)
  const attached = new Set<string>()
  for (const [pane, shown] of panesOf(tx)) {
    const id = shownId(shown)
    if (LIVE[shown.state.at] && id !== null) {
      show(tx, pane, { ...shown, state: { at: 'recovering', id } })
      if (!attached.has(id))
        ask(tx, '_ai.localix/terminals/attach', { terminalId: id }, { action: 'attach', pane })
      attached.add(id)
    } else if (shown.state.at === 'opening') {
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
    }
  }
}

export function onAnyTerminalExited(tx: Tx, params: TerminalsExitedNotification): void {
  // Closed by a client, the end was asked for: the terminal goes quietly, its pane let go, and
  // no end is recorded (its program's echo of the hang-up is not news).
  if (params.closed === true) {
    for (const pane of showing(tx, params.terminalId)) show(tx, pane, null)
    dropTermFlow(tx, params.terminalId)
    dropEntry(tx, params.terminalId)
    return onTerminalExited(tx, params)
  }
  const end = { code: params.code ?? null, signal: params.signal ?? null }
  changeEntry(tx, params.terminalId, { end })
  const live = showing(tx, params.terminalId).filter((pane) => {
    const shown = shownOf(tx, pane)
    return shown !== null && LIVE[shown.state.at]
  })
  if (live.length === 0) return onTerminalExited(tx, params)
  for (const pane of live) {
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
