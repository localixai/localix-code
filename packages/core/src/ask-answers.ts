/**
 * What the daemon is answered for a question, by its kind and what the person did with it, and the
 * questions of a turn that was cancelled answered so.
 */
import type { RequestPermissionResponse } from '@localix-ai/localixd-sdk'
import type { Answer, AskKind, SessionId } from '@localix-code/contracts'

import type { CoreState } from './state.ts'
import type { Tx } from './tx.ts'
import { meta, reply } from './tx.ts'

type Responses = {
  readonly [K in Answer['kind']]: (answer: Extract<Answer, { kind: K }>) => unknown
}

export const CANCELLED: RequestPermissionResponse = { outcome: { outcome: 'cancelled' } }

const ELICITATION: Responses = {
  option: () => ({ action: 'cancel' }),
  form: (answer) => ({ action: 'accept', content: answer.values }),
  accept: () => ({ action: 'accept' }),
  decline: () => ({ action: 'decline' }),
  cancel: () => ({ action: 'cancel' }),
}

export const RESPONSES: { readonly [K in AskKind]: Responses } = {
  permission: {
    option: (answer) => ({ outcome: { outcome: 'selected', optionId: answer.option } }),
    form: () => CANCELLED,
    accept: () => CANCELLED,
    decline: () => CANCELLED,
    cancel: () => CANCELLED,
  },
  form: ELICITATION,
  link: { ...ELICITATION, form: () => ({ action: 'accept' }) },
}

/**
 * The chat's turn was cancelled: each question of its own still open is answered as cancelled, as
 * ACP has a cancelled turn's, and goes. A subagent's is not the turn's: it waits on.
 */
export function cancelTurnAsks(tx: Tx, session: SessionId): void {
  const view = tx.state.view.open[session]
  if (!view || view.asks.length === 0) return
  const gone = new Set<string>()
  for (const [id, ref] of Object.entries(tx.state.asks)) {
    if (ref.session !== session || ref.subagent !== null) continue
    gone.add(id)
    reply(tx, ref.ask, RESPONSES[ref.kind].cancel({ kind: 'cancel' }))
  }
  if (gone.size === 0) return
  const left = Object.entries(tx.state.asks).filter(([id]) => !gone.has(id))
  tx.state = { ...tx.state, asks: Object.fromEntries(left) as CoreState['asks'] }
  meta(tx, session, { asks: view.asks.filter((ask) => !gone.has(ask.id)) })
}
