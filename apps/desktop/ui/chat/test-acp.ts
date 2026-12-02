//! What localixd says to the chat, as ACP v2 and its extension have it, for the chat's tests: the
//! `initialize` answer, a turn's end, an update with what its kind needs. The SDK decodes every
//! message the chat receives, so a test speaks the contract too. It is not a test of its own.
import type { HarnessSummary } from '@localix-ai/localixd-sdk'

/** An agent localixd lists, ready unless the test says otherwise. */
export const agent = (id: string, extra: Partial<HarnessSummary> = {}): HarnessSummary =>
  ({ id, name: id, state: 'ready', ...extra })

/** localixd's answer to `initialize`: ACP v2, the extension advertised, and its agents. */
export const hello = (harnesses: readonly HarnessSummary[] = []) => ({
  protocolVersion: 2,
  info: { name: 'localixd', title: 'Localix', version: '0.1.2' },
  capabilities: { _meta: { 'ai.localix/protocol': 4 } },
  _meta: { 'ai.localix/daemon': { version: '0.1.2', protocol: 4, harnesses } },
})

/** The session's state once a turn is over: why it stopped, and what it used. */
export const idle = (stopReason?: string, usage?: object) =>
  ({ sessionUpdate: 'state_update', state: 'idle', ...(stopReason ? { stopReason } : {}), ...(usage ? { usage } : {}) })

/** A turn's usage, its total split as the contract needs. */
export const used = (totalTokens: number) => ({ totalTokens, inputTokens: totalTokens, outputTokens: 0 })

let message = 0
/** An update of `kind` with `body`; a content kind gets the message id the contract needs. */
export function said(kind: string, body: Record<string, unknown> = {}) {
  const content = /_(message|thought)(_chunk)?$/.test(kind) && !('messageId' in body)
  return { sessionUpdate: kind, ...(content ? { messageId: `m${++message}` } : {}), ...body }
}
