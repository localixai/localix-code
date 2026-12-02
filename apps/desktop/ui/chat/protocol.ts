//! The chat's protocol vocabulary over `@localix-ai/localixd-sdk`: the values its React parts are
//! given in place of raw messages (an option keyed by `id`, a permission question, a listed chat
//! with its agent and turn). ACP's open unions are narrowed by the SDK's own `isKnown*` guards and
//! our `_meta` keys read with `readMeta` alone. No I/O.
import {
  isKnownRequestPermissionSubject,
  readMeta,
  type HarnessMeta,
  type PermissionOption,
  type RequestPermissionRequest,
  type RpcId,
  type SessionConfigOption,
  type SessionConfigSelectOption,
  type SessionEntry,
  type SessionInfo,
  type SubagentMeta,
  type ToolCallUpdate,
  type TurnMeta,
  type WithMeta,
} from '@localix-ai/localixd-sdk'

/** A setting of the open chat's agent as its menus, chips and foot key it: by `id`, its
 *  `configId`. */
export type Option = SessionConfigOption & { readonly id: string }

export const optionsOf = (list: readonly SessionConfigOption[] | null | undefined): Option[] =>
  (list ?? []).map((option) => ({ ...option, id: option.configId }))

/** A mode that asks for no approvals (`ai.localix/approvals: false`): full access, which the chip
 *  marks in the warning colour. */
export function isLoose(value: SessionConfigSelectOption | null | undefined): boolean {
  const read = readMeta('SessionConfigSelectOption', value, 'ai.localix/approvals')
  return read.ok && read.value === false
}

/** A permission the agent asks for, as the composer shows it and answers it by `id`. */
export interface Ask {
  readonly id: RpcId
  readonly sessionId: string
  readonly title: string
  readonly options: readonly PermissionOption[]
  /** The call it is about: the subject's own, or one said from a command it would run. */
  readonly toolCall: ToolCallUpdate
}

/** The call a permission is about: the subject's own call, a command said as the call that runs
 *  it, or the question's title alone (also for a subject of a kind the contract does not name). */
function callOf(params: RequestPermissionRequest): ToolCallUpdate {
  const subject = params.subject && isKnownRequestPermissionSubject(params.subject) ? params.subject : null
  if (subject?.type === 'tool_call') {
    return { ...subject.toolCall, title: subject.toolCall.title || params.title }
  }
  if (subject?.type === 'command') {
    return { toolCallId: subject.toolCallId ?? '', title: params.title, kind: 'execute',
      rawInput: { command: subject.command } }
  }
  return { toolCallId: '', title: params.title }
}

/** The ask a `session/request_permission` makes, request `id`. */
export function askOf(id: RpcId, params: RequestPermissionRequest): Ask {
  return { id, sessionId: params.sessionId, title: params.title, options: params.options,
    toolCall: callOf(params) }
}

/** A chat of the folder as the history lists it: with its agent and its turn read. */
export type Listed = (SessionInfo | SessionEntry) & {
  readonly harness: HarnessMeta | null
  readonly turn: TurnMeta | null
}

export function listed(session: SessionInfo | SessionEntry): Listed {
  const harness = readMeta('SessionInfo', session, 'ai.localix/harness')
  const turn = readMeta('SessionInfo', session, 'ai.localix/turn')
  return {
    ...session,
    harness: harness.ok ? (harness.value ?? null) : null,
    turn: turn.ok ? (turn.value ?? null) : null,
  }
}

/** The subagent marker of an update (`ai.localix/subagent`), or null where it has none or one
 *  that does not fit. */
export function markerOf(update: object | null | undefined): SubagentMeta | null {
  const read = readMeta('ToolCallUpdate', update as WithMeta | null | undefined, 'ai.localix/subagent')
  return read.ok ? (read.value ?? null) : null
}
