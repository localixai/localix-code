/**
 * What the picker shows beside the rail for the tab chosen, when nothing is searched: the models,
 * or what the agent needs first, each in its pane. First match wins: the Add tab; an agent being
 * installed (also before localixd lists it); one signing in or signed out, or whose sign-in failed
 * (its sign-in, `AgentSignIn`); one whose own program is not on the computer (not installed:
 * how to get it, and Check Again); one that cannot run otherwise (its state, and Reinstall where
 * the registry added it); one whose models this chat cannot take (no entry in the select: a new chat with it);
 * else its models. An agent whose sign-in is not known yet shows its models: a chat that then
 * needs a sign-in says so, and the pane follows. Pure.
 */
import type { AgentAction, AgentsView, HarnessView, SignInState } from '@localix-code/contracts'
import { busyWith, harnessId } from '@localix-code/contracts'

import { notInstalled } from '../../home/harness-state.ts'
import { FAVOURITES } from './model-rows.ts'

/** The rail's last tab: adding an agent. */
export const ADD = 'add'

export type Pane =
  | { readonly kind: 'models' }
  | { readonly kind: 'add' }
  | { readonly kind: 'installing'; readonly id: string }
  | { readonly kind: 'signin'; readonly harness: HarnessView }
  | { readonly kind: 'not-installed'; readonly harness: HarnessView }
  | { readonly kind: 'unavailable'; readonly harness: HarnessView }
  | { readonly kind: 'new-chat'; readonly harness: HarnessView }

const MODELS: Pane = { kind: 'models' }

const RUNS: ReadonlySet<string> = new Set(['ready', 'outdated'])

/** What an agent's own change makes its pane, where it decides it. */
const DOING: { readonly [A in AgentAction]: 'installing' | 'signin' | null } = {
  add: 'installing',
  remove: null,
  signin: 'signin',
  signout: null,
}

const SIGNED_OUT: { readonly [S in SignInState]: boolean } = {
  authenticated: false,
  not_required: false,
  unauthenticated: true,
  unknown: false,
}

export interface PaneInput {
  readonly tab: string
  readonly agents: AgentsView
  readonly harnesses: readonly HarnessView[]
  /** How many of the select's models the tab has. */
  readonly models: number
}

/** An agent on the machine, past its own change: what it needs before its models, or them. */
function agentPane(harness: HarnessView, agents: AgentsView, models: number): Pane {
  if (notInstalled(harness.state)) return { kind: 'not-installed', harness }
  if (!RUNS.has(harness.state)) return { kind: 'unavailable', harness }
  if (SIGNED_OUT[agents.signedIn[harness.id] ?? 'unknown'] || agents.failed?.id === harness.id)
    return { kind: 'signin', harness }
  if (models === 0) return { kind: 'new-chat', harness }
  return MODELS
}

export function paneOf({ tab, agents, harnesses, models }: PaneInput): Pane {
  if (tab === ADD) return { kind: 'add' }
  if (tab === FAVOURITES) return MODELS
  const harness = harnesses.find((each) => each.id === tab)
  const id = harness?.id ?? harnessId(tab)
  const action = id === null ? null : busyWith(agents, id)
  const doing = action === null ? null : DOING[action]
  if (doing === 'installing') return { kind: 'installing', id: tab }
  if (!harness) return MODELS
  if (doing === 'signin') return { kind: 'signin', harness }
  return agentPane(harness, agents, models)
}
