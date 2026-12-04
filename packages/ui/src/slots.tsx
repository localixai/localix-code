/**
 * What a host has of its own, as each host has its own look: widgets in the ui's places (the
 * chat's corner, for a host with no title bar). A host passes them to `mount`; a place no host
 * filled draws nothing. What a host does and its commands' keys are data, `HostView`.
 */
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'

export interface Slots {
  /** Over the composer, under the transcript, on every screen that has a composer. */
  readonly overComposer?: ReactNode
  /** The chat's top corner, over every screen: a host with no title bar of its own puts its
   *  actions there (New Chat, History); one that has one (the editor's view) gives nothing. */
  readonly corner?: ReactNode
}

const SlotsContext = createContext<Slots>({})

export const SlotsProvider = SlotsContext.Provider

/** What the host put over the composer. */
export function OverComposer() {
  return <>{useContext(SlotsContext).overComposer ?? null}</>
}

/** The keys the host gives its commands, by command. */
export function Corner() {
  const corner = useContext(SlotsContext).corner
  return corner ? <div className="lx-corner">{corner}</div> : null
}
