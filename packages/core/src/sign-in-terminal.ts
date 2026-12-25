/**
 * An agent's own sign-in program (ACP's `terminal` way), run by the daemon on a terminal of its
 * own where the agent runs (`_ai.localix/terminals/open`, source `signIn`): every host draws it
 * the same from the view (`AgentsView.terminal`), and none runs a program of its own. Its screen
 * comes as frames (`terminals/frame`), what the person types goes back as key events
 * (`terminals/input`), and Cancel closes it (`terminals/close`). A program that ends with 0 made
 * a sign-in, so the agent is asked how it stands; the agent has the last word. One runs at a time.
 */
import type {
  TerminalsExitedNotification,
  TerminalsFrameNotification,
} from '@localix-ai/localixd-sdk'
import type {
  CellSize,
  HarnessId,
  SignInKind,
  SignInRunState,
  SignInTerminal,
  TerminalKey,
} from '@localix-code/contracts'
import { blankScreen, SIGN_IN_COLS, SIGN_IN_ROWS } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import { requestStatus } from './sign-in.ts'
import { frameOf, keyOf } from './terminal-wire.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import { obj, str } from './wire.ts'

export type TerminalAction = 'open' | 'input' | 'resize' | 'close'

/** The ways whose program the daemon runs on a terminal: the rest the agent does itself. */
const RUN_BY_DAEMON: { readonly [K in SignInKind]: boolean } = {
  agent: false,
  terminal: true,
  other: false,
}

const shown = (tx: Tx): SignInTerminal | null => tx.state.view.agents.terminal

/** The daemon's terminal of the sign-in shown, once it answered. */
const terminalOf = (state: SignInRunState): string | null =>
  'terminal' in state ? state.terminal : null

function show(tx: Tx, terminal: SignInTerminal | null): void {
  emit(tx, { op: 'signin.terminal', terminal })
}

function close(tx: Tx, id: HarnessId, terminal: string): void {
  call(
    tx,
    '_ai.localix/terminals/close',
    { terminalId: terminal },
    { kind: 'terminal', id, action: 'close' },
  )
}

/**
 * Runs the agent's program when `method` is a terminal way of it, closing one shown before;
 * false for a way the agent does itself.
 */
export function openSignInTerminal(tx: Tx, id: HarnessId, method: string): boolean {
  const harness = tx.state.view.connection.harnesses.find((each) => each.id === id)
  const way = harness?.signIn.find((each) => each.id === method)
  if (!way || !RUN_BY_DAEMON[way.kind]) return false
  putAway(tx)
  show(tx, {
    id,
    method,
    state: { at: 'opening' },
    screen: blankScreen(SIGN_IN_COLS, SIGN_IN_ROWS),
  })
  const source = { kind: 'signIn' as const, harnessId: id, methodId: method }
  call(
    tx,
    '_ai.localix/terminals/open',
    { source, cols: SIGN_IN_COLS, rows: SIGN_IN_ROWS },
    { kind: 'terminal', id, action: 'open' },
  )
  return true
}

/** Closes the program shown, under way or ended, and forgets it. */
function putAway(tx: Tx): void {
  const now = shown(tx)
  if (!now) return
  const terminal = terminalOf(now.state)
  if (terminal !== null) close(tx, now.id, terminal)
  show(tx, null)
}

/** Cancel on an agent's sign-in: its program, when it is the one shown. */
export function cancelSignInTerminal(tx: Tx, id: HarnessId): boolean {
  if (shown(tx)?.id !== id) return false
  putAway(tx)
  return true
}

/** What the person typed, sent to the program while it runs. */
export function signInKeys(tx: Tx, id: HarnessId, keys: readonly TerminalKey[]): void {
  const now = shown(tx)
  if (now?.id !== id || now.state.at !== 'running' || keys.length === 0) return
  const [first, ...rest] = keys.map(keyOf)
  if (first === undefined) return
  call(
    tx,
    '_ai.localix/terminals/input',
    { terminalId: now.state.terminal, events: [first, ...rest] },
    { kind: 'terminal', id, action: 'input' },
  )
}

/** The place that shows the program's terminal, in cells: the program is drawn to it. */
export function signInSize(tx: Tx, id: HarnessId, { cols, rows }: CellSize): void {
  const now = shown(tx)
  if (now?.id !== id || now.state.at !== 'running') return
  if (now.screen.cols === cols && now.screen.rows === rows) return
  call(
    tx,
    '_ai.localix/terminals/resize',
    { terminalId: now.state.terminal, cols, rows },
    { kind: 'terminal', id, action: 'resize' },
  )
}

/** `terminals/open` answered: the program runs, unless it was put away meanwhile. */
export function onTerminalOpened(tx: Tx, id: HarnessId, result: unknown): void {
  const terminal = str(obj(result), 'terminalId')
  if (terminal === null) return log(tx, 'warn', `${id}'s sign-in terminal came with no id`)
  const now = shown(tx)
  if (now?.id !== id || now.state.at !== 'opening') return close(tx, id, terminal)
  show(tx, { ...now, state: { at: 'running', terminal } })
}

export function onTerminalFailed(
  tx: Tx,
  id: HarnessId,
  action: TerminalAction,
  error: CallError,
): void {
  log(tx, 'warn', `${id}'s sign-in terminal: ${action} failed: ${error.message}`)
  const now = shown(tx)
  if (action !== 'open' || now?.id !== id || now.state.at !== 'opening') return
  show(tx, { ...now, state: { at: 'failed', why: error.message } })
}

export function onTerminalFrame(tx: Tx, params: TerminalsFrameNotification): void {
  const now = shown(tx)
  if (now === null || terminalOf(now.state) !== params.terminalId) return
  emit(tx, { op: 'terminal.frame', frame: frameOf(params) })
}

/** The program ended: its last screen stays; a zero status asks the agent how it stands. */
export function onTerminalExited(tx: Tx, params: TerminalsExitedNotification): void {
  const now = shown(tx)
  if (now === null || now.state.at !== 'running' || now.state.terminal !== params.terminalId) return
  const end = { code: params.code ?? null, signal: params.signal ?? null }
  const well = end.code === 0
  const agent = well ? 'asked' : 'none'
  show(tx, { ...now, state: { at: 'ended', terminal: now.state.terminal, end, agent } })
  if (well) requestStatus(tx, now.id)
}

/**
 * The agent answered how it stands, or cannot say (`silent`): the ended program of `id` is no
 * longer waiting on it, so its place says what came of the sign-in rather than checking forever.
 */
export function onSignInChecked(tx: Tx, id: HarnessId, agent: 'said' | 'silent'): void {
  const now = shown(tx)
  if (now?.id !== id || now.state.at !== 'ended' || now.state.agent !== 'asked') return
  show(tx, { ...now, state: { ...now.state, agent } })
}

/** The daemon's process ended: its terminals with it. */
export function dropSignInTerminal(tx: Tx): void {
  if (shown(tx)) show(tx, null)
}
