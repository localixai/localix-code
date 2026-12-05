/**
 * What a host has of its own, as each host has its own look: widgets in the ui's places (the
 * chat's corner, for a host with no title bar) and the frame of the panels (a phone's sheet). A host passes them to `mount`; a place no host
 * filled draws nothing. What a host does and its commands' keys are data, `HostView`.
 */
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'

/** A panel over the screen (the chats, usage, agents), for a host that frames it itself. */
export interface HostPanel {
  readonly open: boolean
  readonly title: string
  readonly close: () => void
  readonly body: ReactNode
}

export interface Slots {
  /** The chat's top corner, over every screen: a host with no title bar of its own puts its
   *  actions there (New Chat, History); one that has one (the editor's view) gives nothing. */
  readonly corner?: ReactNode
  /**
   * The frame the panels are drawn in, for a host with its own (the phone's sheet from the
   * bottom); without it the ui draws them over the screen with a back button.
   */
  readonly panel?: (panel: HostPanel) => ReactNode
}

const SlotsContext = createContext<Slots>({})

export const SlotsProvider = SlotsContext.Provider

/** What the host gave of its own. */
export function useSlots(): Slots {
  return useContext(SlotsContext)
}

/** The host's actions in the chat's corner. */
export function Corner() {
  const corner = useContext(SlotsContext).corner
  return corner ? <div className="lx-corner">{corner}</div> : null
}
