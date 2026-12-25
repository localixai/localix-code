/**
 * The daemon's error answers made readable, and put where the person sees them: a notice in the
 * session it concerns, or a notification when no session does. Every one is logged too; none is
 * dropped quietly.
 */
import type { Item, NoticeLevel, PromptPart, SessionId } from '@localix-code/contracts'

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

/** A notice as a chat's item; `retry` is the message its Retry sends again. */
const noticeItem = (
  tx: Tx,
  level: NoticeLevel,
  text: string,
  retry: readonly PromptPart[] | null = null,
): Item => ({ kind: 'notice', id: makeId(tx, 'notice'), level, text, subagent: null, retry })

export function notice(tx: Tx, session: SessionId, level: NoticeLevel, text: string): void {
  if (tx.state.view.open[session]) put(tx, session, noticeItem(tx, level, text))
}

/**
 * An error notice for a failure with an ACP code; none when the agent only wants a sign-in, which
 * is the news that it is signed out (`sign-in.ts`) and offered as such over the composer.
 */
export function errorNotice(tx: Tx, session: SessionId, text: string, code: number | null): void {
  const view = tx.state.view.open[session]
  if (!view || wantsSignIn(tx, view.harness?.id ?? null, code)) return
  notice(tx, session, 'error', text)
}

/** A refusal's `data` for the log, short; nothing when it has none. */
function dataOf(error: CallError): string {
  if (error.data === undefined || error.data === null) return ''
  const said = JSON.stringify(error.data)
  return said === undefined || said === '{}' ? '' : ` ${said.slice(0, 300)}`
}

/** A refused request about one session: a notice there, else a notification; always a log. */
export function refused(tx: Tx, what: string, session: SessionId | null, error: CallError): void {
  const text = `${what}: ${describe(error)}`
  // The log keeps what the daemon added (`data`): an internal error's cause is often only there.
  log(tx, 'warn', `${text} [${error.code}]${dataOf(error)}`)
  if (session && tx.state.view.open[session]) return errorNotice(tx, session, text, error.code)
  effect(tx, { kind: 'notify', level: 'error', text, session })
}

/**
 * A chat or a prompt answered "not offered": every agent takes a prompt, so what was not offered is
 * opening the chat again, which the daemon does in a new process of an agent that ended. One that
 * does not reopen chats never will, so the words say what to do and there is no Retry.
 */
const CANNOT_REOPEN = -32601
const NOT_FOUND = -32002
const REOPEN_TEXT = 'Its agent cannot reopen this chat. Start a new chat to go on.'
const NOT_FOUND_TEXT = 'Its agent no longer has this chat. Start a new chat to go on.'

/** Plain words for a chat its agent cannot reopen or no longer has; null for any other refusal. */
const goneWords = ({ code }: CallError): string | null =>
  code === CANNOT_REOPEN ? REOPEN_TEXT : code === NOT_FOUND ? NOT_FOUND_TEXT : null

/** Why a chat was not opened, for the person. */
export const whyNotOpen = (error: CallError): string => goneWords(error) ?? describe(error)

/** Opening a chat refused: plain words when its agent cannot reopen or no longer has the chat. */
export function refusedOpen(tx: Tx, session: SessionId, error: CallError): void {
  const plain = goneWords(error)
  if (plain === null) return refused(tx, 'The session could not be opened', session, error)
  log(tx, 'warn', `The session could not be opened: ${describe(error)} [${error.code}]`)
  if (!tx.state.view.open[session])
    return effect(tx, { kind: 'notify', level: 'error', text: plain, session })
  notice(tx, session, 'error', plain)
}

/**
 * The agent did not take the queue's first prompt, and the queue stands with it (`queue.ts`): why,
 * in the chat; its message waits, so there is nothing to retry.
 */
export function refusedPrompt(tx: Tx, session: SessionId, error: CallError): void {
  const gone = error.code === CANNOT_REOPEN
  const text = gone ? REOPEN_TEXT : `The agent did not take the message: ${describe(error)}`
  log(tx, 'warn', `The agent did not take the message: ${describe(error)} [${error.code}]`)
  if (wantsSignIn(tx, tx.state.view.open[session]?.harness?.id ?? null, error.code)) return
  // A raw refusal is reported by its method and code; the words for a chat gone are our own.
  if (!gone) effect(tx, { kind: 'refused', method: 'session/prompt', code: error.code })
  notice(tx, session, 'error', text)
}

/** localixd did not take the person's message, whose parts cannot come back into the field: why,
 *  the message kept for Retry. */
export function failedPrompt(
  tx: Tx,
  session: SessionId,
  { why, code }: { readonly why: string; readonly code: number },
  parts: readonly PromptPart[] | null,
): void {
  const text = `The message was not sent: ${why}`
  effect(tx, { kind: 'refused', method: '_ai.localix/queue/put', code })
  if (!tx.state.view.open[session])
    return effect(tx, { kind: 'notify', level: 'error', text, session })
  put(tx, session, noticeItem(tx, 'error', text, parts))
}
