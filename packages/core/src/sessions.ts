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
import type { CoreIntent, HarnessId, ItemId, SessionId, ViewId } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import { initialOptions, syncDraftModel } from './draft.ts'
import { describe, refused } from './errors.ts'
import { launched, launchFailed } from './launch.ts'
import { closeLocal, evictOverflow, freshView, touchOpen } from './open.ts'
import { commandsOf, optionsOf } from './options.ts'
import { onPrompt } from './prompts.ts'
import { noteModel } from './prefs.ts'
import { harnessOf } from './session-meta.ts'
import { wantsSignIn } from './sign-in.ts'
import type { Tag } from './state.ts'
import { newLive } from './state.ts'
import type { Tx } from './tx.ts'
import { call, effect, emit, liveOf, mcpServers, post, servesTools } from './tx.ts'
import { list, obj, sessionOf } from './wire.ts'
import { remember } from './views.ts'

/** Mode option carried into a new session started via a model pick, if known for `harness`. */
function carriedMode(tx: Tx, harness: HarnessId | null): InitialSessionConfigOption | null {
  const draft = tx.state.view.draft
  const draftMode = draft.options.find((option) => option.category === 'mode')
  if (
    harness !== null &&
    harness === draft.harness &&
    !draft.loading &&
    draftMode &&
    typeof draftMode.value === 'string'
  ) {
    return { configId: draftMode.id, type: 'id', value: draftMode.value }
  }
  const remembered = harness ? tx.state.view.settings.recentModes[harness] : undefined
  return remembered ? { configId: 'mode', type: 'id', value: remembered } : null
}

/** Initial options for `session/new`; remembers a model picked from another harness and keeps mode. */
function newOptions(
  tx: Tx,
  harness: HarnessId | null,
  model: Extract<CoreIntent, { type: 'session.new' }>['model'],
): InitialSessionConfigOption[] {
  if (!model) return initialOptions(tx)
  const mode = carriedMode(tx, harness)
  noteModel(tx, model.value)
  syncDraftModel(tx, model.value)
  return [{ configId: model.option, type: 'id', value: model.value }, ...(mode ? [mode] : [])]
}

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
  // A model picked for it starts with that model and any remembered mode for its harness.
  const configOptions = newOptions(tx, harness, intent.model)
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

/** Records `chosenMode` on a new session when its mode matches a remembered or picked one. */
function initialChosenMode(
  tx: Tx,
  harness: HarnessId | null,
  options: readonly ReturnType<typeof optionsOf>[number][],
) {
  const mode = options.find((option) => option.category === 'mode')
  if (!mode || typeof mode.value !== 'string') return null
  const remembered = tx.state.view.settings.recentModes[harness ?? 'default']
  const picked = Object.hasOwn(tx.state.draft.chosen, mode.id)
    ? tx.state.draft.chosen[mode.id]
    : undefined
  return mode.value === remembered || mode.value === picked
    ? { option: mode.id, value: mode.value }
    : null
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
  const options = optionsOf(list(answer, 'configOptions'))
  const session = {
    ...freshView(id, { title: row?.title ?? '', cwd, harness }, 'live'),
    history: 'complete' as const,
    options,
    commands: commandsOf(list(answer, 'availableCommands')),
  }
  if (!tx.state.view.open[id]) {
    const chosenMode = initialChosenMode(tx, harness?.id ?? null, options)
    tx.state = {
      ...tx.state,
      live: { ...tx.state.live, [id]: { ...newLive(cwd), resumed: true, chosenMode } },
    }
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
