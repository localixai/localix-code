/**
 * What the host does beyond the chat (`HostView`, from its own answers and readers): a control
 * that posts an optional intent is drawn only when the host answers it (or, for a diff, when it
 * can show one), a kind of context is
 * offered only when the host can read it, and keys and hints are the host's own words. Nothing
 * here asks which host the page runs in.
 */
import type { Action, HostAbility, HostView, KeyBinding } from '@localix-code/contracts'
import { createContext, useContext } from 'react'

/** Until the host says, it does nothing optional: nothing is drawn that might not work. */
const NOTHING: HostView = { intents: [], context: [], bindings: {}, dropHint: null, daemon: [] }

const AbilitiesContext = createContext<HostView>(NOTHING)

export const AbilitiesProvider = AbilitiesContext.Provider

/** All the host said it does. */
export function useAbilities(): HostView {
  return useContext(AbilitiesContext)
}

/** Whether the host answers this optional intent, or can show this intent's result. */
export function useCan(intent: HostAbility): boolean {
  return useContext(AbilitiesContext).intents.includes(intent)
}

/** Which of a problem's actions the host does: a button for any other would do nothing. */
export function useDaemonActions(): readonly Action[] {
  return useContext(AbilitiesContext).daemon
}

/** The keys the host binds its own commands to, by command; none for a host with none. */
export function useBindings(): Readonly<Record<string, KeyBinding>> {
  return useContext(AbilitiesContext).bindings
}

/** What the host asks of a drag the page cannot take, or null. */
export function useDropHint(): string | null {
  return useContext(AbilitiesContext).dropHint
}
