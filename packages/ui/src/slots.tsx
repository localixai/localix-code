/**
 * What a host has of its own, as each host has its own look: widgets in the ui's places (the
 * chat's corner, for a host with no title bar) and the frame of the panels (a phone's sheet). A host passes them to `mount`; a place no host
 * filled draws nothing. What a host does and its commands' keys are data, `HostView`.
 */
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'

import type { Product } from './welcome/products.ts'
import type { SignIn } from './welcome/account.tsx'

/** A page of the app a host may show in a place of its own: the plan usage, the agents, localixd. */
export type AppPage = 'usage' | 'agents' | 'daemon'

/**
 * A host's own places for what the ui shows as panels over the screen: the web's workspace keeps
 * the chats in its side and shows each page as a tab in its centre, so nothing lies over it.
 */
export interface HostPlaces {
  /** Shows the host's own list of chats (and puts the keyboard in its search). */
  readonly chats: () => void
  /** Shows `page` in the host's place for it. */
  readonly page: (page: AppPage) => void
}

/** A panel over the screen (the chats, usage, agents), for a host that frames it itself. */
export interface HostPanel {
  readonly open: boolean
  readonly title: string
  readonly close: () => void
  readonly body: ReactNode
}

export interface Slots {
  /**
   * Which of Localix Code's places this page is (the app, the editor, Chrome, the phone): its
   * welcome opens on that place's own step and marks it among the four. A host that names none
   * shows no welcome.
   */
  readonly here?: Product
  /**
   * The host shows the welcome itself, over its whole window (the app lays a page of its own over
   * every view it holds, `mountWelcome`): its chats never show it.
   */
  readonly ownWelcome?: boolean
  /**
   * The host shows the Localix Account in a place of its own (the app's side, at its foot): the
   * chats then leave theirs out, so the account is in one place on the screen.
   */
  readonly ownAccount?: boolean
  /**
   * The ways this host offers to sign in to a Localix account, and how to start one: the welcome
   * then opens on them, with a way on without one. None where the host offers no account.
   */
  readonly signIn?: SignIn
  /** The chat's top corner, over every screen: a host with no title bar of its own puts its
   *  actions there (New Chat, History); one that has one (the editor's view) gives nothing. */
  readonly corner?: ReactNode
  /**
   * The frame the panels are drawn in, for a host with its own (the phone's sheet from the
   * bottom); without it the ui draws them over the screen with a back button.
   */
  readonly panel?: (panel: HostPanel) => ReactNode
  /** The host's own places for the chats and the app's pages: given, no panel opens over the
   *  screen, each goes there (`HostPlaces`). Takes the place of `panel`. */
  readonly places?: HostPlaces
  /** The chat is a pane of a bigger window (the web's workspace): the model picker rises over the
   *  composer, the chat's own width, rather than a drawer over the whole window. */
  readonly pickerOverComposer?: boolean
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
  /**
   * What a new chat shows in place of "Starting localixd" when the host has no daemon to start:
   * the phone, opened with no server yet, says so and offers to add one. None elsewhere.
   */
  readonly noDaemon?: ReactNode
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
