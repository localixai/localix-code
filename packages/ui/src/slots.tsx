/**
 * What a host has of its own, as each host has its own look: widgets in the ui's places (the
 * chat's corner, for a host with no title bar) and the frame of the panels (a phone's sheet). A host passes them to `mount`; a place no host
 * filled draws nothing. What a host does and its commands' keys are data, `HostView`.
 */
import type { ReactNode } from 'react'
import type { HarnessId } from '@localix-code/contracts'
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
  /**
   * A sign-in the host runs itself for an agent that has no way of signing in through the chat
   * (one that asks for its own command in a terminal): the phone's server signs Claude Code in
   * through the phone's browser. Null for an agent the host cannot sign in.
   */
  readonly signIn?: (id: HarnessId) => (() => void) | null
  /**
   * The host's own way of adding agents, shown in the agents panel after those on the machine
   * (the phone puts the agents its own server installs there, each with its progress); none
   * elsewhere. The ui names no agent itself (S21).
   */
  readonly agentsOffer?: ReactNode
  /**
   * A host with its own stack of layers (the phone's Back closes the top one) is told when a
   * dialog of the ui opens and closes, and how to close it. A hook: called on every render.
   */
  readonly useLayer?: (open: boolean, close: () => void) => void
  /**
   * Where a host puts a dialog of the ui, in place of the ui's own layer over the page: a host
   * whose sheets are layers of their own (the phone's, which keep focus and the pointer inside
   * them) gives a layer of the same kind, so the sheets under it step aside while it is up and
   * its field takes the keys. `close` is the dialog's Cancel.
   */
  readonly frameDialog?: (card: ReactNode, close: () => void) => ReactNode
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
