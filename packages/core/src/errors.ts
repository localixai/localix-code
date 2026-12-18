/**
 * The daemon's error answers made readable, and put where the person sees them: a notice in the
 * session it concerns, or a notification when no session does. Every one is logged too; none is
 * dropped quietly.
 */
import type { NoticeLevel, PromptPart, SessionId } from '@localix-code/contracts'

import { wantsSignIn } from './sign-in.ts'
import type { CallError } from './link.ts'
import type { Tx } from './tx.ts'
import { effect, log, makeId, put } from './tx.ts'
import { obj, str } from './wire.ts'

const KNOWN: Readonly<Record<number, string>> = {
  [-32003]: 'Not allowed on this device',
  [-32002]: 'Not found',
  [-32602]: 'Refused',
  [-32603]: 'The daemon failed',
  [-32601]: 'Not offered',
}

/** One line for the person: what kind of refusal, the daemon's words and its reason. */
export function describe(error: CallError): string {
  const data = obj(error.data)
  const reason = str(data, 'reason')
  const capability = str(data, 'capability')
  const what = KNOWN[error.code]
  const head = what ? `${what}: ${error.message}` : error.message
  const extra = [capability, reason].filter((part): part is string => part !== null)
  return extra.length > 0 ? `${head} (${extra.join(', ')})` : head
}

export function notice(tx: Tx, session: SessionId, level: NoticeLevel, text: string): void {
  if (!tx.state.view.open[session]) return
  put(tx, session, {
    kind: 'notice',
    id: makeId(tx, 'notice'),
    level,
    text,
    subagent: null,
    retry: null,
  })
}

/**
 * An error notice for a failure with an ACP code; none when the agent only wants a sign-in, which
 * is the news that it is signed out (`sign-in.ts`) and offered as such over the composer.
 */
export function errorNotice(tx: Tx, session: SessionId, text: string, code: number | null): void {
  const view = tx.state.view.open[session]
  if (!view || wantsSignIn(tx, view.harness?.id ?? null, code)) return
  put(tx, session, {
    kind: 'notice',
    id: makeId(tx, 'notice'),
    level: 'error',
    text,
    subagent: null,
    retry: null,
  })
}

/** A refused request about one session: a notice there, else a notification; always a log. */
/** A refusal's `data` for the log, short; nothing when it has none. */
function dataOf(error: CallError): string {
  if (error.data === undefined || error.data === null) return ''
  const said = JSON.stringify(error.data)
  return said === undefined || said === '{}' ? '' : ` ${said.slice(0, 300)}`
}

export function refused(tx: Tx, what: string, session: SessionId | null, error: CallError): void {
  const text = `${what}: ${describe(error)}`
  // The log keeps what the daemon added (`data`): an internal error's cause is often only there.
  log(tx, 'warn', `${text} [${error.code}]${dataOf(error)}`)
  if (session && tx.state.view.open[session]) return errorNotice(tx, session, text, error.code)
  effect(tx, { kind: 'notify', level: 'error', text, session })
}

/**
 * A prompt answered "not offered": every agent takes a prompt, so what was not offered is opening
 * the chat again, which the daemon does in a new process of an agent that ended. One that does
 * not reopen chats never will, so the words say what to do and there is no Retry.
 */
const CANNOT_REOPEN = -32601
const NOT_FOUND = -32002
const REOPEN_TEXT =
  'The agent cannot open this chat again: it does not reopen chats after it restarts. Start a new chat to go on.'
const NOT_FOUND_TEXT =
  'This session was not found by the agent: it may have been deleted or moved. Start a new chat to go on.'

/** Opening a chat refused: plain words when its agent cannot reopen or no longer has the chat. */
export function refusedOpen(tx: Tx, session: SessionId, error: CallError): void {
  const plain =
    error.code === CANNOT_REOPEN ? REOPEN_TEXT : error.code === NOT_FOUND ? NOT_FOUND_TEXT : null
  if (plain === null) return refused(tx, 'The session could not be opened', session, error)
  log(tx, 'warn', `The session could not be opened: ${describe(error)} [${error.code}]`)
  if (!tx.state.view.open[session])
    return effect(tx, { kind: 'notify', level: 'error', text: plain, session })
  notice(tx, session, 'error', plain)
}

/** The agent did not take the person's message: refused as above, the message kept for Retry. */
export function failedPrompt(
  tx: Tx,
  session: SessionId,
  error: CallError,
  parts: readonly PromptPart[] | null,
): void {
  const gone = error.code === CANNOT_REOPEN
  const text = gone ? REOPEN_TEXT : `The prompt was not sent: ${describe(error)}`
  log(tx, 'warn', `The prompt was not sent: ${describe(error)} [${error.code}]`)
  const harness = tx.state.view.open[session]?.harness?.id ?? null
  if (wantsSignIn(tx, harness, error.code)) return
  // A raw refusal is reported by its method and code; the words for a chat gone are our own.
  if (!gone) effect(tx, { kind: 'refused', method: 'session/prompt', code: error.code })
  if (!tx.state.view.open[session])
    return effect(tx, { kind: 'notify', level: 'error', text, session })
  const id = makeId(tx, 'notice')
  const retry = gone ? null : parts
  put(tx, session, {
    kind: 'notice',
    id,
    level: 'error',
    text,
    subagent: null,
    retry,
  })
}
