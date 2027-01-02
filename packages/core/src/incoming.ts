/**
 * What the daemon sends, decoded by the SDK, dispatched by what it is: an answer by its request's
 * tag, a request or a notification by its method, each through a registry typed over its union.
 * An answer to a request no longer waited for is logged; nothing is dropped unsaid.
 */
import { onSpoke, onSpoken } from './saying.ts'
import { onVoiceEnded, onVoiceHeard, onVoices, VOICE_ANSWERS } from './voice.ts'
import { onElicitation, onElicitationComplete, onPermission, onWithdrawnAsk } from './asks.ts'
import { onAccessAsk, onAccessWithdrawn } from './access-asks.ts'
import { refused } from './errors.ts'
import type { RpcId } from '@localix-ai/localixd-sdk'

import { sessionId } from '@localix-code/contracts'

import type { AskMethod, CallError, DaemonAsk, DaemonNote, NoteMethod } from './link.ts'
import {
  onAgentFailed,
  onAgentResult,
  onCatalogFailed,
  onCatalogResult,
  onPreparing,
  onSignIn,
} from './agents.ts'
import { AGENT_WORD_ANSWERS, onSignInChanged } from './agent-word.ts'
import { ALIVE_ANSWERS } from './alive.ts'
import { onSessionUpdate } from './fold.ts'
import { onTerminalFailed, onTerminalOpened } from './sign-in-terminal.ts'
import {
  onAnyTerminalExited,
  onAnyTerminalFrame,
  onTermFailed,
  onTerminalSecret,
  onTerminalTitle,
  onTermOpened,
  onTermSettled,
} from './person-terminals.ts'
import {
  onTerminalFolder,
  onTerminalForeground,
  onTerminalsListed,
  onTerminalStatus,
} from './terminal-entries.ts'
import { onTerminalBell, onTerminalNotice, onTerminalStep } from './terminal-told.ts'
import { endRecovery, onAccess, onChanged, onHarnesses, onList } from './list.ts'
import { onUsage } from './usage.ts'
import { onHistory, onHistoryFailed } from './older.ts'
import { onGap, onResumed, onResumeFailed, readRest } from './open.ts'
import { onOptionFailed, onOptionResult } from './options.ts'
import { QUEUE_ANSWERS } from './queue-answers.ts'
import { onQueue } from './queue.ts'
import { onDraftFailed, onDraftOptions, syncDraftFromRecent } from './draft.ts'
import { onPeekFailed, onPeekResult } from './handover-answer.ts'
import { onCreated, onCreateFailed, onDeleted, onSessionCallFailed } from './sessions.ts'
import { SHARED_ANSWERS } from './shared-answers.ts'
import { onFavourites } from './favourites.ts'
import {
  onOpened,
  onOpenFailed,
  onProjectFailed,
  onProjects,
  onProjectsFailed,
} from './projects.ts'
import type { Answers } from './answers.ts'
import { ACCOUNT_ANSWERS, onAuthChanged, onRequest, onTrust } from './localix-account.ts'
import { TASK_ANSWERS, TASK_NOTES } from './tasks/index.ts'
import { DEVICE_ANSWERS, onDevicesChanged } from './devices.ts'
import {
  onLogFailed,
  onLogged,
  onLogs,
  onMachine,
  onMachineFailed,
  onRestartFailed,
} from './machine.ts'
import { onPrefFailed, onPrefs, onPrefsFailed } from './prefs.ts'
import type { Tag } from './state.ts'
import { runs } from './turn.ts'
import type { Tx } from './tx.ts'
import { log, settle } from './tx.ts'
import { onWhole, onWholeFailed } from './whole-tool.ts'

const quiet = () => undefined

const ANSWERS: Answers = {
  list: {
    ok: (tx, tag, result) => onList(tx, tag.page, result),
    // What is shown is all there will be for now: not recovering any more, whatever came.
    fail: (tx, _tag, error) => {
      endRecovery(tx)
      refused(tx, 'The session list could not be read', null, error)
    },
  },
  projects: {
    ok: (tx, _tag, result) => onProjects(tx, result),
    fail: (tx, _tag, error) => onProjectsFailed(tx, error),
  },
  project: {
    ok: (tx, _tag, result) => onProjects(tx, result),
    fail: (tx, _tag, error) => onProjectFailed(tx, error),
  },
  projectOpen: {
    ok: (tx, tag, result) => onOpened(tx, tag.folder, result),
    fail: (tx, tag, error) => onOpenFailed(tx, tag.folder, error),
  },
  projectClose: { ok: quiet, fail: quiet },
  prefs: {
    ok: (tx, _tag, result) => {
      onPrefs(tx, result)
      syncDraftFromRecent(tx)
    },
    fail: (tx, _tag, error) => onPrefsFailed(tx, error),
  },
  pref: {
    ok: (tx, _tag, result) => onPrefs(tx, result),
    fail: (tx, _tag, error) => onPrefFailed(tx, error),
  },
  machine: {
    ok: (tx, _tag, result) => onMachine(tx, result),
    fail: (tx, _tag, error) => onMachineFailed(tx, error),
  },
  // The daemon answers, then runs again: every client links again and asks anew.
  restart: { ok: () => undefined, fail: (tx, _tag, error) => onRestartFailed(tx, error) },
  logs: {
    ok: (tx, _tag, result) => onLogs(tx, result),
    fail: (tx, _tag, error) => onLogFailed(tx, error),
  },
  follow: { ok: () => undefined, fail: (tx, _tag, error) => onLogFailed(tx, error) },
  ...ACCOUNT_ANSWERS,
  ...ALIVE_ANSWERS,
  ...AGENT_WORD_ANSWERS,
  ...DEVICE_ANSWERS,
  ...TASK_ANSWERS,
  ...VOICE_ANSWERS,

  usage: {
    ok: (tx, _tag, result) => onUsage(tx, result, true),
    fail: (tx, _tag, error) => log(tx, 'warn', `usage could not be read: ${error.message}`),
  },
  catalog: {
    ok: (tx, _tag, result) => onCatalogResult(tx, result),
    fail: (tx, _tag, error) => onCatalogFailed(tx, error),
  },
  agent: {
    ok: (tx, tag, result) => {
      onAgentResult(tx, tag, result)
      // A switch of account signs in once its sign-out is answered, from that answer.
      if (tag.signInBy !== undefined) onSignIn(tx, tag.id, tag.signInBy)
    },
    fail: (tx, tag, error) => onAgentFailed(tx, tag.id, tag.action, error),
  },
  terminal: {
    ok: (tx, tag, result) => {
      if (tag.action === 'open') onTerminalOpened(tx, tag.id, result)
    },
    fail: (tx, tag, error) => onTerminalFailed(tx, tag.id, tag.action, error),
  },
  term: {
    ok: (tx, tag, result) => {
      if (tag.action === 'list') onTerminalsListed(tx, result)
      if (tag.action === 'open') onTermOpened(tx, result, tag.pane, tag.openSeq)
      onTermSettled(tx, tag)
    },
    fail: (tx, tag, error) => onTermFailed(tx, tag, error),
  },
  watch: {
    ok: quiet,
    fail: (tx, _tag, error) => log(tx, 'warn', `usage is not watched: ${error.message}`),
  },
  new: {
    ok: (tx, tag, result) => onCreated(tx, tag, result),
    fail: (tx, tag, error) => onCreateFailed(tx, tag, error),
  },
  resume: {
    ok: (tx, tag, result) => onResumed(tx, tag.session, result),
    fail: (tx, tag, error) => onResumeFailed(tx, tag.session, error),
  },
  history: {
    ok: (tx, tag, result) => onHistory(tx, tag.session, result),
    fail: (tx, tag, error) => onHistoryFailed(tx, tag.session, error),
  },
  step: {
    ok: (tx, tag, result) => onWhole(tx, tag.session, tag.tool, result),
    fail: (tx, tag, error) => onWholeFailed(tx, tag.session, tag.tool, error),
  },
  ...QUEUE_ANSWERS,
  ...SHARED_ANSWERS,
  option: {
    ok: (tx, tag, result) => onOptionResult(tx, tag.session, result),
    fail: (tx, tag, error) => onOptionFailed(tx, tag.session, error),
  },
  delete: {
    ok: (tx, tag) => onDeleted(tx, tag.session),
    // Always surface delete failures as a page notification: the caller may already have left the
    // session or deleted it from the drawer while another view is in front.
    fail: (tx, _tag, error) => onSessionCallFailed(tx, 'delete', null, error),
  },
  rename: {
    ok: quiet,
    fail: (tx, tag, error) => onSessionCallFailed(tx, 'rename', tag.session, error),
  },
  draft: {
    ok: (tx, tag, result) => onDraftOptions(tx, tag.fetch, result),
    fail: (tx, tag, error) => onDraftFailed(tx, tag.fetch, error),
  },
  peek: {
    ok: (tx, tag, result) => onPeekResult(tx, tag.chat, result),
    fail: (tx, tag, error) => onPeekFailed(tx, tag.chat, error),
  },
  unpeek: {
    ok: quiet,
    fail: (tx, tag, error) => log(tx, 'debug', `${tag.chat} stays open: ${error.message}`),
  },
  cancelTerminal: {
    ok: quiet,
    fail: (tx, tag, error) => onSessionCallFailed(tx, 'cancelTerminal', tag.session, error),
  },
  cancelTool: {
    ok: quiet,
    fail: (tx, tag, error) => onSessionCallFailed(tx, 'cancelTool', tag.session, error),
  },
}

type Untyped = {
  ok: (tx: Tx, tag: Tag, result: unknown) => void
  fail: (tx: Tx, tag: Tag, error: CallError) => void
}
const answerOf = (tag: Tag): Untyped => ANSWERS[tag.kind] as Untyped

/** The answer to request `id`, by its tag's entry. */
export function onResult(tx: Tx, id: number, result: unknown): void {
  const tag = settle(tx, id)
  if (tag === null) return log(tx, 'debug', `an answer to request ${id}, no longer waited for`)
  answerOf(tag).ok(tx, tag, result)
}

/** The error answer to request `id`, by its tag's entry. */
export function onError(tx: Tx, id: number, error: CallError): void {
  const tag = settle(tx, id)
  if (tag === null) return log(tx, 'debug', `an error to request ${id}, no longer waited for`)
  answerOf(tag).fail(tx, tag, error)
}

type Notes = {
  readonly [M in NoteMethod]: (tx: Tx, params: Extract<DaemonNote, { method: M }>['params']) => void
}

const NOTIFICATIONS: Notes = {
  'session/update': (tx, params) => {
    const session = sessionId(params.sessionId)
    const ran = session !== null && runs(tx, session)
    onSessionUpdate(tx, params)
    if (ran && !runs(tx, session)) readRest(tx, session)
  },
  'elicitation/complete': onElicitationComplete,
  '_ai.localix/sessions/changed': onChanged,
  '_ai.localix/usage/changed': (tx, params) => onUsage(tx, params, false),
  '_ai.localix/models/favorites_changed': (tx, params) => onFavourites(tx, params),
  '_ai.localix/prefs/changed': (tx, params) => {
    onPrefs(tx, params)
    syncDraftFromRecent(tx)
  },
  '_ai.localix/voice/changed': (tx, params) => onVoices(tx, params),
  '_ai.localix/voice/heard': (tx, params) => onVoiceHeard(tx, params),
  '_ai.localix/voice/ended': (tx, params) => onVoiceEnded(tx, params),
  '_ai.localix/voice/spoke': (tx, params) => onSpoke(tx, params),
  '_ai.localix/voice/spoken': (tx, params) => onSpoken(tx, params),
  '_ai.localix/projects/changed': (tx, params) => onProjects(tx, params),
  ...TASK_NOTES,
  '_ai.localix/daemon/log': (tx, params) => onLogged(tx, params),
  '_ai.localix/auth/changed': (tx, params) => onAuthChanged(tx, params),
  '_ai.localix/trust/changed': (tx, params) => onTrust(tx, params),
  '_ai.localix/trust/request': (tx, params) => onRequest(tx, params),
  '_ai.localix/harnesses/changed': onHarnesses,
  '_ai.localix/harnesses/preparing': onPreparing,
  'auth/status_update': onSignInChanged,
  '_ai.localix/access/changed': onAccess,
  '_ai.localix/devices/changed': (tx) => onDevicesChanged(tx),
  '_ai.localix/session/gap': onGap,
  '_ai.localix/queue/changed': (tx, params) => {
    const session = sessionId(params.sessionId)
    if (!session) return
    onQueue(tx, session, params.queue)
    if (params.queue.held) readRest(tx, session)
  },
  '_ai.localix/terminals/frame': onAnyTerminalFrame,
  '_ai.localix/terminals/exited': onAnyTerminalExited,
  '_ai.localix/terminals/title': onTerminalTitle,
  '_ai.localix/terminals/secret': onTerminalSecret,
  '_ai.localix/terminals/foreground': onTerminalForeground,
  '_ai.localix/terminals/folder': onTerminalFolder,
  '_ai.localix/terminals/status': onTerminalStatus,
  '_ai.localix/terminals/step': onTerminalStep,
  '_ai.localix/terminals/bell': onTerminalBell,
  '_ai.localix/terminals/notice': onTerminalNotice,
}

export function onNotified(tx: Tx, note: DaemonNote): void {
  const handle = NOTIFICATIONS[note.method] as (tx: Tx, params: DaemonNote['params']) => void
  handle(tx, note.params)
}

type Asks = {
  readonly [M in AskMethod]: (
    tx: Tx,
    ask: RpcId,
    params: Extract<DaemonAsk, { method: M }>['params'],
  ) => void
}

const REQUESTS: Asks = {
  'session/request_permission': onPermission,
  'elicitation/create': onElicitation,
  '_ai.localix/access/ask': onAccessAsk,
}

export function onAsked(tx: Tx, ask: RpcId, request: DaemonAsk): void {
  const handle = REQUESTS[request.method] as (tx: Tx, ask: RpcId, params: unknown) => void
  handle(tx, ask, request.params)
}

/** The daemon withdrew a question (`$/cancel_request`: answered elsewhere, or its work ended). */
export function onWithdrawn(tx: Tx, ask: RpcId): void {
  if (!onAccessWithdrawn(tx, ask)) onWithdrawnAsk(tx, ask)
}
