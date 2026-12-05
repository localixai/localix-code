/**
 * Where Sign In takes the person for an agent: the host's own sign-in for it where the host has
 * one (the phone signs its servers' agents in itself, whatever the agent names), else the agents
 * panel, but only while the agent names a way to sign in from here (`signable`); null where there
 * is nowhere to go.
 */
import type { HarnessId } from '@localix-code/contracts'

import { useShowAgents } from '../../home/history.tsx'
import { useSlots } from '../../slots.tsx'

export function useSignIn(harness: HarnessId | null, signable: boolean): (() => void) | null {
  const showAgents = useShowAgents()
  const hostSignIn = useSlots().signIn
  const own = harness ? hostSignIn?.(harness) : undefined
  return own ?? (signable ? showAgents : null)
}
