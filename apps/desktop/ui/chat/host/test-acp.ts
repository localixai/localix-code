//! What localixd says to the chat, as ACP v2 and its extension have it, for the client's tests:
//! the `initialize` answer and the agents it lists. The SDK decodes every message the chat
//! receives, so a test speaks the contract too. It is not a test of its own.
import type { HarnessSummary } from '@localix-ai/localixd-sdk'

/** An agent localixd lists, ready unless the test says otherwise. */
export const agent = (id: string, extra: Partial<HarnessSummary> = {}): HarnessSummary =>
  ({ id, name: id, state: 'ready', ...extra })

/** localixd's answer to `initialize`: ACP v2, the extension advertised, and its agents. */
export const hello = (harnesses: readonly HarnessSummary[] = []) => ({
  protocolVersion: 2,
  info: { name: 'localixd', title: 'Localix', version: '0.1.2' },
  capabilities: { _meta: { 'ai.localix/protocol': 5 } },
  _meta: { 'ai.localix/daemon': { version: '0.1.2', protocol: 5, harnesses } },
})
