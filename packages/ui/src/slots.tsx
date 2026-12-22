/**
 * What a host has of its own, as each host has its own look: widgets in the ui's places (the
 * chat's corner, for a host with no title bar) and the frame of the panels (a phone's sheet). A host passes them to `mount`; a place no host
 * filled draws nothing. What a host does and its commands' keys are data, `HostView`.
 */
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'

import type { Keeper } from './home/keeper.ts'
import type { MachinesSlot } from './machines/machine-list.ts'
import type { AppSettings } from './home/settings-app.tsx'
import type { Welcomed } from './welcome/products.ts'

/** A page of the app a host may show in a place of its own: the plan usage, the agents, localixd. */
export type AppPage = 'usage' | 'agents' | 'daemon' | 'settings' | 'machines'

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
   * Which of Localix Code's places this page is, where it shows the welcome (the editor, Chrome):
   * the welcome opens on that place's own step and marks it among the four. A host that names
   * none shows no welcome.
   */
  readonly here?: Welcomed
  /**
   * The host shows the Localix Account in a place of its own (the app's side, at its foot): the
   * chats then leave theirs out, so the account is in one place on the screen.
   */
  readonly ownAccount?: boolean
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
  /** Opens a project of the machine (a workspace's): a new chat with no project open offers the
   *  recent ones. None where the host opens no project. */
  readonly openProject?: (path: string) => void
  /**
   * The localixd the host's app keeps for the person (a computer's app: found, installed,
   * updated by its shell): the status bar's item and Settings' localixd show it. None where the
   * host keeps none (a browser, a phone).
   */
  readonly keeper?: Keeper
  /** What an app adds to Settings of its own (a phone's: the hand's touches, its updates,
   *  About); none in a browser. */
  readonly app?: AppSettings
  /**
   * The host serves its window to the agents of its chats (the `window` tool): Settings offers
   * Agents › Agent access. None where it serves none.
   */
  readonly agentWindow?: true
  /** The page is in a browser's tab, whose own permission its alerts need: Settings asks for it.
   *  None in an app, whose notices are the system's, and in an editor's panel. */
  readonly browserAlerts?: true
  /** The machines the window can reach and what the host can do with them, for the machines
   *  screen; none where the host knows only the machine it is on. */
  readonly machines?: MachinesSlot
}

const SlotsContext = createContext<Slots>({})

export const SlotsProvider = SlotsContext.Provider

/** What the host gave of its own. */
export function useSlots(): Slots {
  return useContext(SlotsContext)
}

/** The workspace's own places for the app's pages, for what the host drew into it (the crumbs'
 *  Machines…); null outside a workspace. */
type PagePlaces = Pick<HostPlaces, 'page'>

const PlacesContext = createContext<PagePlaces | null>(null)

export const PlacesProvider = PlacesContext.Provider

export function usePlaces(): PagePlaces | null {
  return useContext(PlacesContext)
}

/** The host's actions in the chat's corner. */
export function Corner() {
  const corner = useContext(SlotsContext).corner
  return corner ? <div className="lx-corner">{corner}</div> : null
}
