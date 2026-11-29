/**
 * The daemon's error answers made readable, and put where the person sees them: a notice in the
 * session it concerns, or a notification when no session does. Every one is logged too; none is
 * dropped quietly.
 */
import type { NoticeLevel, SessionId } from '@localix-acp/contracts'
import type { RpcError } from '@localix-acp/rpc'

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
export function describe(error: RpcError): string {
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
  put(tx, session, { kind: 'notice', id: makeId(tx, 'notice'), level, text, subagent: null })
}

/** A refused request about one session: a notice there, else a notification; always a log. */
export function refused(tx: Tx, what: string, session: SessionId | null, error: RpcError): void {
  const text = `${what}: ${describe(error)}`
  log(tx, 'warn', `${text} [${error.code}]`)
  if (session && tx.state.view.open[session]) return notice(tx, session, 'error', text)
  effect(tx, { kind: 'notify', level: 'error', text, session })
}
