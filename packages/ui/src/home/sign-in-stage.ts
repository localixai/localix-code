/**
 * Where one agent's sign-in stands, read from the view model alone, so that every place showing
 * it (the model picker, the agents panel) shows the same: the ways to sign in, with why the last
 * one failed; starting, until the agent asks anything; what it asks (a page to open, a key);
 * waiting for the browser once its page was opened; signed in. A sign-in the person cancelled
 * comes back to its ways with nothing said: stopping is no failure. Pure.
 */
import type {
  AgentAction,
  AgentsView,
  Ask,
  HarnessId,
  SignInRunState,
  SignInState,
} from '@localix-code/contracts'
import { busyWith } from '@localix-code/contracts'

import { plainRefusal } from './sign-in-words.ts'

export type SignInStage =
  | { readonly at: 'ways'; readonly why: string | null }
  | { readonly at: 'starting' }
  | { readonly at: 'asked'; readonly ask: Ask }
  | { readonly at: 'waiting'; readonly url: string; readonly message: string }
  | { readonly at: 'signed' }

const SIGNING: { readonly [A in AgentAction]: boolean } = {
  add: false,
  remove: false,
  signin: true,
  signout: false,
}

const SIGNED: { readonly [S in SignInState]: boolean } = {
  authenticated: true,
  not_required: true,
  unauthenticated: false,
  unknown: false,
}

/** Whether a sign-in's program goes on, by where its run is (S5). */
const GOES_ON: { readonly [A in SignInRunState['at']]: boolean } = {
  opening: true,
  running: true,
  ended: false,
  failed: false,
}

/** Whether `id` is being signed in now, by itself or by its program. */
export function signingIn(agents: AgentsView, id: HarnessId): boolean {
  const action = busyWith(agents, id)
  const run = agents.terminal
  return (action !== null && SIGNING[action]) || (run?.id === id && GOES_ON[run.state.at])
}

export function signInStage(agents: AgentsView, id: HarnessId): SignInStage {
  const action = busyWith(agents, id)
  if (action !== null && SIGNING[action]) {
    if (agents.asking?.id === id) return { at: 'asked', ask: agents.asking.ask }
    if (agents.waiting?.id === id)
      return { at: 'waiting', url: agents.waiting.url, message: agents.waiting.message }
    return { at: 'starting' }
  }
  if (SIGNED[agents.signedIn[id] ?? 'unknown']) return { at: 'signed' }
  const failed = agents.failed
  return {
    at: 'ways',
    why: failed?.id === id && SIGNING[failed.action] ? plainRefusal(failed.message) : null,
  }
}
