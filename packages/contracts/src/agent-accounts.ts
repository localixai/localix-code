/**
 * What a page asks of an agent's account besides signing it in (`agent.signin`): signing it out,
 * and switching it to another account, which signs it out and, once the daemon answers, signs it
 * in again by one of its ways.
 */
import type { HarnessId } from './brand.ts'

export const AGENT_ACCOUNT_INTENT_NAMES = ['agent.signout', 'agent.switch'] as const

export type AgentAccountIntent =
  | { readonly type: 'agent.signout'; readonly id: HarnessId }
  /** Switch a harness's account: sign it out, and once the daemon answers, sign it in by `method`. */
  | { readonly type: 'agent.switch'; readonly id: HarnessId; readonly method: string }
