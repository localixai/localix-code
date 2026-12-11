/**
 * The person's terminals on the daemon (`_ai.localix/terminals/*`), whichever device opened them:
 * their list, asked as a host is about to show it, and the one shown in place of the chat, viewed
 * while it shows. Its frames are folded by the view; what the person types, scrolls and resizes
 * goes back; its title and whether it reads a password are kept beside its screen. Showing one
 * sizes it to this device, since the device the person is at sizes the terminal, whichever opened
 * it. Hiding it stops viewing it here; the program goes on. A program that ends leaves its last
 * screen with how it ended.
 */
import type {
  TerminalsExitedNotification,
  TerminalsFrameNotification,
  TerminalsSecretNotification,
  TerminalsTitleNotification,
} from '@localix-ai/localixd-sdk'
import type { ShownTerminal, TerminalFindStep, TerminalKey } from '@localix-code/contracts'
import { blankScreen, shownId } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import type { TermAction } from './state.ts'
import { onTerminalExited, onTerminalFrame } from './sign-in-terminal.ts'
import { changeEntry, titleOf } from './terminal-entries.ts'
import { frameOf, keyOf } from './terminal-wire.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import { obj, str } from './wire.ts'

const shownOf = (tx: Tx): ShownTerminal | null => tx.state.view.terminals.shown

function show(tx: Tx, shown: ShownTerminal | null): void {
  emit(tx, { op: 'terminal.shown', shown })
}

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

function ask(tx: Tx, method: string, params: object, action: TermAction): void {
  call(tx, method as never, params as never, { kind: 'term', action })
}

/** Stops viewing the shown terminal, if any: the program runs on. */
function letGo(tx: Tx): void {
  const id = shownId(shownOf(tx))
  if (id !== null) ask(tx, '_ai.localix/terminals/detach', { terminalId: id }, 'other')
  show(tx, null)
}

export function listTerminals(tx: Tx): void {
  ask(tx, '_ai.localix/terminals/list', {}, 'list')
}

export function newTerminal(tx: Tx, cwd: string, cols: number, rows: number): void {
  letGo(tx)
  show(tx, viewing(null, cols, rows))
  ask(tx, '_ai.localix/terminals/open', { source: { kind: 'shell' }, cwd, cols, rows }, 'open')
}

export function showTerminal(tx: Tx, id: string, cols: number, rows: number): void {
  if (shownId(shownOf(tx)) === id) return resizeTerminal(tx, cols, rows)
  letGo(tx)
  const listed = tx.state.view.terminals.list?.find((each) => each.id === id)
  show(tx, { ...viewing(id, cols, rows), title: listed?.title ?? null })
  ask(tx, '_ai.localix/terminals/attach', { terminalId: id }, 'attach')
  ask(tx, '_ai.localix/terminals/resize', { terminalId: id, cols, rows }, 'other')
}

export function hideTerminal(tx: Tx): void {
  letGo(tx)
  listTerminals(tx)
}

export function typeIntoTerminal(tx: Tx, keys: readonly TerminalKey[]): void {
  const shown = shownOf(tx)
  if (shown?.state.at !== 'running' || keys.length === 0) return
  const events = keys.map(keyOf)
  ask(tx, '_ai.localix/terminals/input', { terminalId: shown.state.id, events }, 'other')
}

export function resizeTerminal(tx: Tx, cols: number, rows: number): void {
  const shown = shownOf(tx)
  if (shown?.state.at !== 'running') return
  if (shown.screen.cols === cols && shown.screen.rows === rows) return
  ask(tx, '_ai.localix/terminals/resize', { terminalId: shown.state.id, cols, rows }, 'other')
}

export function scrollTerminal(tx: Tx, by: number | null): void {
  const id = shownId(shownOf(tx))
  if (id === null || by === 0) return
  if (by === null) ask(tx, '_ai.localix/terminals/scrollTo', { terminalId: id }, 'other')
  else ask(tx, '_ai.localix/terminals/scroll', { terminalId: id, by: Math.trunc(by) }, 'other')
}

/** A step of the find in the shown terminal; the frames that follow carry where it stands. */
export function findInTerminal(tx: Tx, step: TerminalFindStep): void {
  const id = shownId(shownOf(tx))
  if (id === null) return
  ask(tx, '_ai.localix/terminals/find', { terminalId: id, find: step }, 'other')
}

export function closeTerminal(tx: Tx, id: string): void {
  if (shownId(shownOf(tx)) === id) show(tx, null)
  ask(tx, '_ai.localix/terminals/close', { terminalId: id }, 'other')
  listTerminals(tx)
}

export function onTermOpened(tx: Tx, result: unknown): void {
  const id = str(obj(result), 'terminalId')
  const shown = shownOf(tx)
  if (id === null) return log(tx, 'warn', 'a terminal came with no id')
  if (shown?.state.at !== 'opening') {
    ask(tx, '_ai.localix/terminals/close', { terminalId: id }, 'other')
    return
  }
  show(tx, { ...shown, state: { at: 'running', id } })
  listTerminals(tx)
}

export function onTermFailed(tx: Tx, action: TermAction, error: CallError): void {
  log(tx, 'warn', `a terminal's ${action} failed: ${error.message}`)
  const shown = shownOf(tx)
  if (shown === null) return
  const lost = (action === 'open' && shown.state.at === 'opening') || action === 'attach'
  if (lost) show(tx, { ...shown, state: { at: 'failed', why: error.message } })
}

export function onAnyTerminalFrame(tx: Tx, params: TerminalsFrameNotification): void {
  if (shownId(shownOf(tx)) !== params.terminalId) return onTerminalFrame(tx, params)
  emit(tx, { op: 'terminal.frame', frame: frameOf(params) })
}

export function onAnyTerminalExited(tx: Tx, params: TerminalsExitedNotification): void {
  const shown = shownOf(tx)
  if (shown?.state.at !== 'running' || shown.state.id !== params.terminalId) {
    return onTerminalExited(tx, params)
  }
  const end = { code: params.code ?? null, signal: params.signal ?? null }
  show(tx, { ...shown, state: { at: 'ended', id: shown.state.id, end } })
}

export function onTerminalTitle(tx: Tx, params: TerminalsTitleNotification): void {
  const title = titleOf(params.title)
  changeEntry(tx, params.terminalId, { title })
  const shown = shownOf(tx)
  if (shownId(shown) !== params.terminalId || shown === null) return
  if (shown.title !== title) show(tx, { ...shown, title })
}

export function onTerminalSecret(tx: Tx, params: TerminalsSecretNotification): void {
  const shown = shownOf(tx)
  if (shownId(shown) !== params.terminalId || shown === null) return
  if (shown.secret !== params.reading) show(tx, { ...shown, secret: params.reading })
}
