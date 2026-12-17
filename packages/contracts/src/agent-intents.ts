/**
 * What a page asks of the machine's agents (its harnesses): the registry's list, how each stands,
 * one added, defined by its command, taken away, asked again, every one checked again, and one
 * signed in. Gathered for the bridge's one list and union (`module-intents.ts`).
 */
import type { HarnessId } from './brand.ts'
import type { CommandWords } from './own-agent.ts'

export const AGENT_INTENT_NAMES = [
  'agents.catalog',
  'agents.status',
  'agent.add',
  'agent.define',
  'agent.remove',
  'agent.check',
  'agents.refresh',
  'agent.signin',
] as const

export type AgentIntent =
  /** Fetch the ACP registry's list of agents for the agents panel (`ViewState.agents`). */
  | { readonly type: 'agents.catalog' }
  /** Ask each running agent whose sign-in is not known yet how it stands (`agents.signedIn`). */
  | { readonly type: 'agents.status' }
  /** Install one of the registry's agents as a harness; `force` installs it again. */
  | { readonly type: 'agent.add'; readonly id: HarnessId; readonly force: boolean }
  /** Add an agent the registry does not list by the command that starts it (`commandWords`). */
  | {
      readonly type: 'agent.define'
      readonly id: HarnessId
      readonly name: string
      readonly argv: CommandWords
    }
  /** Take away a harness added from the registry or by its command. */
  | { readonly type: 'agent.remove'; readonly id: HarnessId }
  /** Ask one agent again how it signs in and how it stands: the person's press on its row. */
  | { readonly type: 'agent.check'; readonly id: HarnessId }
  /** Check every agent again now (`_ai.localix/harnesses/refresh`): the model picker opened,
   *  once each time, so an agent installed meanwhile shows at once. */
  | { readonly type: 'agents.refresh' }
  /**
   * Sign a harness in by one of its ways (`HarnessView.signIn`): one the agent does itself is
   * asked of it; its own program (a `terminal` way) the daemon runs on a terminal of its own,
   * whose screen the view keeps (`AgentsView.terminal`).
   */
  | { readonly type: 'agent.signin'; readonly id: HarnessId; readonly method: string }
