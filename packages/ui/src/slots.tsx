/**
 * What a host has of its own, as each host has its own look: widgets in the ui's places (the app
 * puts its branch and changes over the composer, the editor nothing) and the keys of its
 * commands (the editor's by default; the app has none of them). A host passes them to `mount`;
 * a place no host filled draws nothing.
 */
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'

import type { Binding } from './lib/keycaps.ts'
import { KEYBINDINGS } from './lib/keycaps.ts'

export interface Slots {
  /** Over the composer, under the transcript, on every screen that has a composer. */
  readonly overComposer?: ReactNode
  /** The keys of the host's commands, by command; the editor's when not given. */
  readonly bindings?: Readonly<Record<string, Binding>>
}

const SlotsContext = createContext<Slots>({})

export const SlotsProvider = SlotsContext.Provider

/** What the host put over the composer. */
export function OverComposer() {
  return <>{useContext(SlotsContext).overComposer ?? null}</>
}

/** The keys the host gives its commands, by command. */
export function useBindings(): Readonly<Record<string, Binding>> {
  return useContext(SlotsContext).bindings ?? KEYBINDINGS
}
