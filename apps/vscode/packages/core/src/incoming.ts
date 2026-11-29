/**
 * Every line from the daemon, framed and parsed by the peer, dispatched by what it is: an
 * answer by its request's tag, a request or a notification by its method, each through a
 * registry. An invalid line or an answer to nothing is logged; nothing is dropped unsaid.
 */
import type { ClientNotifications } from '@localix-acp/acp'
import type { Incoming, RequestId, RpcError } from '@localix-acp/rpc'
import { frame, receive } from '@localix-acp/rpc'

import {
  onCancelRequest,
  onElicitation,
  onElicitationComplete,
  onPermission,
  onUnknownRequest,
} from './asks.ts'
import { onGreeted, onGreetFailed } from './connection.ts'
import { refused } from './errors.ts'
import { onSessionUpdate } from './fold.ts'
import { onAccess, onChanged, onHarnesses, onList, onPending, onSince } from './list.ts'
import { onTurnUsage, onUsage } from './usage.ts'
import { onGap, onHistory, onHistoryFailed, onResumed, onResumeFailed } from './open.ts'
import { onOptionFailed, onOptionResult } from './options.ts'
import { onPromptFailed, onPromptResult } from './prompts.ts'
import { onDraftFailed, onDraftOptions } from './draft.ts'
import { onPeekFailed, onPeekResult, onPeekUpdate } from './handover-answer.ts'
import { onCreated, onCreateFailed, onDeleted, onSessionCallFailed } from './sessions.ts'
import type { Tag } from './state.ts'
import type { Tx } from './tx.ts'
import { log } from './tx.ts'

type Answers = {
  readonly [K in Tag['kind']]: {
    readonly ok: (tx: Tx, tag: Extract<Tag, { kind: K }>, result: unknown) => void
    readonly fail: (tx: Tx, tag: Extract<Tag, { kind: K }>, error: RpcError) => void
  }
}

const quiet = () => undefined

const ANSWERS: Answers = {
  initialize: {
    ok: (tx, _tag, result) => onGreeted(tx, result),
    fail: (tx, _tag, error) => onGreetFailed(tx, error),
  },
  list: {
    ok: (tx, tag, result) => onList(tx, tag.page, result),
    fail: (tx, _tag, error) => refused(tx, 'The session list could not be read', null, error),
  },
  since: {
    ok: (tx, _tag, result) => onSince(tx, result),
    fail: (tx, _tag, error) => refused(tx, 'The session list could not be caught up', null, error),
  },
  usage: {
    ok: (tx, _tag, result) => onUsage(tx, result, true),
    fail: (tx, _tag, error) => log(tx, 'warn', `usage could not be read: ${error.message}`),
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
  prompt: {
    ok: (tx, tag, result) => {
      onPromptResult(tx, tag.session, tag.key, result)
      onTurnUsage(tx, tag.session, result)
    },
    fail: (tx, tag, error) => onPromptFailed(tx, tag.session, error),
  },
  option: {
    ok: (tx, tag, result) => onOptionResult(tx, tag.session, result),
    fail: (tx, tag, error) => onOptionFailed(tx, tag.session, error),
  },
  delete: {
    ok: (tx, tag) => onDeleted(tx, tag.session),
    fail: (tx, tag, error) => onSessionCallFailed(tx, 'delete', tag.session, error),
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
    ok: (tx, tag) => onPeekResult(tx, tag.chat),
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
  fail: (tx: Tx, tag: Tag, error: RpcError) => void
}
const answerOf = (tag: Tag): Untyped => ANSWERS[tag.kind] as Untyped

type Notify = (tx: Tx, params: unknown) => void

/** A session's update: a chat read apart for a prompt takes its own, an open one the rest. */
function onUpdate(tx: Tx, params: unknown): void {
  if (!onPeekUpdate(tx, params)) onSessionUpdate(tx, params)
}

const NOTIFICATIONS: { readonly [M in keyof ClientNotifications | '$/cancel_request']?: Notify } = {
  'session/update': onUpdate,
  'elicitation/complete': onElicitationComplete,
  '$/cancel_request': onCancelRequest,
  '_ai.localix/sessions/changed': onChanged,
  '_ai.localix/sessions/pending': onPending,
  '_ai.localix/usage/changed': (tx, params) => onUsage(tx, params, false),
  '_ai.localix/harnesses/changed': onHarnesses,
  '_ai.localix/access/changed': onAccess,
  '_ai.localix/session/gap': onGap,
}
const BY_METHOD: Readonly<Record<string, Notify | undefined>> = NOTIFICATIONS

type Ask = (tx: Tx, id: RequestId, params: unknown) => void

const REQUESTS: Readonly<Record<string, Ask>> = {
  'session/request_permission': onPermission,
  'elicitation/create': onElicitation,
}

type Kinds = {
  readonly [K in Incoming<Tag>['kind']]: (
    tx: Tx,
    message: Extract<Incoming<Tag>, { kind: K }>,
  ) => void
}

const KINDS: Kinds = {
  response: (tx, message) => answerOf(message.tag).ok(tx, message.tag, message.result),
  error: (tx, message) => answerOf(message.tag).fail(tx, message.tag, message.error),
  request: (tx, message) => {
    const ask = Object.hasOwn(REQUESTS, message.method) ? REQUESTS[message.method] : undefined
    if (ask) return ask(tx, message.id, message.params)
    onUnknownRequest(tx, message.id, message.method)
  },
  notification: (tx, message) => {
    const handle = Object.hasOwn(BY_METHOD, message.method) ? BY_METHOD[message.method] : undefined
    if (handle) return handle(tx, message.params)
    log(tx, 'debug', `a notification '${message.method}' was skipped`)
  },
  invalid: (tx, message) =>
    log(
      tx,
      'warn',
      `an invalid line from localixd (${message.reason}): ${message.line.slice(0, 200)}`,
    ),
}

function dispatch(tx: Tx, line: string): void {
  const got = receive(tx.state.peer, line)
  tx.state = { ...tx.state, peer: got.peer }
  const handle = KINDS[got.message.kind] as (tx: Tx, message: Incoming<Tag>) => void
  handle(tx, got.message)
}

/** Text from the daemon's stdout, cut anywhere: every line it completes, in order. */
export function onData(tx: Tx, chunk: string): void {
  const framed = frame(tx.state.buffer, chunk)
  tx.state = { ...tx.state, buffer: framed.buffer }
  if (framed.overflows > 0)
    log(tx, 'error', `${framed.overflows} line(s) from localixd over 64 MiB were dropped`)
  for (const line of framed.lines) dispatch(tx, line)
}
