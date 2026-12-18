/**
 * What the person does to whole sessions: start one (`session/new`, in the folder asked or the
 * workspace's first, in the harness picked or the new chat's, with the new chat's options as its
 * first values, `draft.ts`, or the one model picked for it), delete one, rename one, stop one tool call or one terminal. A new
 * session opens at once and the page that asked is routed to it; started by its first prompt,
 * that prompt is sent as soon as the session is made and the page hears `launch` (`launch.ts`).
 */
import type {
  HarnessPick,
  InitialSessionConfigOption,
  NewSessionRequest,
} from '@localix-ai/localixd-sdk'
import type { CoreIntent, ItemId, SessionId, ViewId } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import { initialOptions } from './draft.ts'
import { describe, refused } from './errors.ts'
import { launched, launchFailed } from './launch.ts'
import { closeLocal, evictOverflow, freshView, touchOpen } from './open.ts'
import { commandsOf, optionsOf } from './options.ts'
import { onPrompt } from './prompts.ts'
import { harnessOf } from './session-meta.ts'
import { wantsSignIn } from './sign-in.ts'
import type { Tag } from './state.ts'
import { newLive } from './state.ts'
import type { Tx } from './tx.ts'
import { call, effect, emit, liveOf, mcpServers, post, servesTools } from './tx.ts'
import { list, obj, sessionOf } from './wire.ts'
import { remember } from './views.ts'

export function onNew(tx: Tx, view: ViewId, intent: Extract<CoreIntent, { type: 'session.new' }>) {
  // A model picked in a started chat starts the new one in that chat's folder.
  const from = intent.model ? liveOf(tx, intent.model.from)?.cwd : undefined
  const cwd = intent.cwd ?? from ?? tx.state.view.workspace.folders[0]?.path ?? null
  const launch = intent.prompt
  if (cwd === null) {
    const text = 'Open a folder first: a session runs in a folder.'
    if (launch) return launchFailed(tx, { view, launch }, text)
    return effect(tx, { kind: 'notify', level: 'warning', text, session: null })
  }
  if (launch && !tx.state.conn.greeted) {
    return launchFailed(tx, { view, launch }, 'localixd is not running yet; try again in a moment.')
  }
  const harness = intent.harness ?? tx.state.view.draft.harness
  // A model picked for it is the one value it starts with: the draft's are another harness's.
  const configOptions: InitialSessionConfigOption[] = intent.model
    ? [{ configId: intent.model.option, type: 'id', value: intent.model.value }]
    : initialOptions(tx)
  const served = `new-${tx.state.seq}`
  tx.state = { ...tx.state, seq: tx.state.seq + 1 }
  const params: NewSessionRequest = {
    cwd,
    mcpServers: mcpServers(tx, served),
    ...(configOptions.length > 0 ? { configOptions } : {}),
    ...(harness ? { _meta: { 'ai.localix/harness': { id: harness } satisfies HarnessPick } } : {}),
  }
  call(tx, 'session/new', params, { kind: 'new', view, cwd, launch, served })
}

export function onCreated(tx: Tx, tag: Extract<Tag, { kind: 'new' }>, result: unknown): void {
  const { view, cwd, launch } = tag
  const answer = obj(result)
  const id = sessionOf(answer)
  if (!id) {
    launchFailed(tx, { view, launch }, 'localixd answered without a session.')
    return refused(tx, 'The session was not started', null, malformed('session/new'))
  }
  // The host's tools were declared for this chat under its key: the host learns whose it is.
  if (servesTools(tx)) effect(tx, { kind: 'served', key: tag.served, chat: id })
  const row = tx.state.view.sessions.find((entry) => entry.id === id)
  const harness = harnessOf('NewSessionResponse', answer) ?? row?.harness ?? null
  const session = {
    ...freshView(id, { title: row?.title ?? '', cwd, harness }, 'live'),
    history: 'complete' as const,
    options: optionsOf(list(answer, 'configOptions')),
    commands: commandsOf(list(answer, 'availableCommands')),
  }
  if (!tx.state.view.open[id]) {
    tx.state = { ...tx.state, live: { ...tx.state.live, [id]: { ...newLive(cwd), resumed: true } } }
    emit(tx, { op: 'session.open', session })
  }
  touchOpen(tx, id)
  if (view !== null) {
    remember(tx, view, { kind: 'session', session: id })
    post(tx, view, { type: 'route', route: { kind: 'session', session: id } })
  }
  evictOverflow(tx)
  if (!launch) return
  onPrompt(tx, { type: 'prompt', session: id, key: launch.key, parts: launch.parts })
  launched(tx, view, launch, id)
}

/** `session/new` was refused: a launch hears why, a plain one is told as before. */
export function onCreateFailed(tx: Tx, tag: Extract<Tag, { kind: 'new' }>, error: CallError): void {
  if (tag.launch) {
    if (!wantsSignIn(tx, tx.state.view.draft.harness, error.code))
      effect(tx, { kind: 'refused', method: 'session/new', code: error.code })
    return launchFailed(tx, tag, `Could not start the chat: ${describe(error)}`, error.code)
  }
  onSessionCallFailed(tx, 'new', null, error)
}

function malformed(method: string): CallError {
  return { code: -32603, message: `${method} answered without a session`, data: null }
}

export function onDelete(tx: Tx, id: SessionId): void {
  call(tx, 'session/delete', { sessionId: id }, { kind: 'delete', session: id })
}

export function onDeleted(tx: Tx, id: SessionId): void {
  emit(tx, { op: 'row.remove', id })
  closeLocal(tx, id)
}

export function onRename(tx: Tx, id: SessionId, title: string): void {
  call(tx, '_ai.localix/session/rename', { sessionId: id, title }, { kind: 'rename', session: id })
}

export function onToolCancel(tx: Tx, session: SessionId, tool: ItemId): void {
  call(
    tx,
    'tool_call/cancel',
    { sessionId: session, toolCallId: tool },
    {
      kind: 'cancelTool',
      session,
    },
  )
}

/** Stop one background terminal alone; the turn and the rest of the work go on. */
export function onTerminalCancel(tx: Tx, session: SessionId, terminal: string): void {
  const params = { sessionId: session, terminalId: terminal }
  call(tx, 'terminal/cancel', params, { kind: 'cancelTerminal', session })
}

/** What a refused request about a session was, for the person. */
const WHAT: Readonly<Record<string, string>> = {
  delete: 'The session was not deleted',
  rename: 'The session was not renamed',
  cancelTool: 'The tool call was not stopped',
  cancelTerminal: 'The command was not stopped',
  new: 'The session was not started',
}

export function onSessionCallFailed(tx: Tx, what: string, id: SessionId | null, error: CallError) {
  refused(tx, WHAT[what] ?? what, id, error)
}
