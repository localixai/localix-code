/**
 * What a host has of its own, as each host has its own look: widgets in the ui's places (the
 * chat's corner, where its chat is a panel). A host passes them to `mount`; a place no host
 * filled draws nothing. What a host does and its commands' keys are data, `HostView`.
 */
import type { VoiceEnd } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'

import type { Keeper } from './home/keeper.ts'
import type { MachinesSlot } from './machines/machine-list.ts'
import type { AppSettings } from './home/settings-app.tsx'
import type { Dictate } from './voice/dictation.ts'
import type { SpokenCommand } from './voice/spoken-words.ts'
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

/** A thing of the host's own to start with, a row of an empty chat. */
interface HostStart {
  readonly id: string
  /** The name of a codicon. */
  readonly glyph: string
  readonly label: string
  readonly run: () => void
}

/**
 * A chat in a small window over another app: nothing of the project's stands over its composer
 * (Git, tips, what is open), and nothing of the turn under its words, only what needs the person.
 */
export interface Small {
  /** What the empty field asks for. */
  readonly asks: string
  /** What may be said to it, told one after another while it listens. */
  readonly hints: readonly string[]
  /** A line of its own between the field and the composer's tools: what can be done there, or what
   *  became of it. */
  readonly row: ReactNode
  /** What stands among the composer's tools, before the round button; `restore` gives the keys back to
   *  the field. */
  readonly tools: (restore: () => void) => ReactNode
  /** What the microphone says of itself, with the window's own key. */
  readonly speak: string
  /** The key that calls the window is held down: the microphone listens as long. */
  readonly held: boolean
  /** The person has opened it to speak: the microphone opens with it, for who talks by voice. */
  readonly listens: boolean
  /** The person is at something in the app under it: only once they are back is anything listened after. */
  readonly aside: boolean
  /** They said a word that may be for the window itself; false, there is nothing for it to do, and it is a message. */
  readonly told: (command: SpokenCommand) => boolean
  /** They said the name of a thing that can be done there, and it is done; false, it is none. */
  readonly deed: (text: string) => boolean
  /** Presses what is called so in the window under it: whether that is done, or, null, it is no name to look for. */
  readonly presses: (text: string) => Promise<boolean> | null
  /** A voice is heard in the field, or, null, is over. */
  readonly heard: (voice: Dictate | null) => void
  /** Why a voice ended by itself, for the window to say in its own line. */
  readonly fell: (why: VoiceEnd) => void
  /** Names of what stands under the window, likely to be said. */
  readonly names: readonly string[]
  /** How to speak here, said once the first language has come. */
  readonly ready: string
  /** Opens the app's Settings at the languages that can be spoken. */
  readonly settings: () => void
}

export interface Slots {
  /** What an empty chat offers of the host's own, before the chat's rows; none elsewhere. */
  readonly starts?: readonly HostStart[]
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
  /** The chat's top corner, over every screen: where a host whose chat is a panel puts what the
   *  chat is steered by (New Session, History, Settings). */
  readonly corner?: ReactNode
  /** The host's own places for the chats and the app's pages: given, no panel opens over the
   *  screen, each goes there (`HostPlaces`). */
  readonly places?: HostPlaces
  /** The chat is a pane of a bigger window (the web's workspace): the model picker rises over the
   *  composer, the chat's own width, rather than a drawer over the whole window. */
  readonly pickerOverComposer?: boolean
  /** The chat is a small window over another app (`Small`). */
  readonly small?: Small
  /** The composer always names the mode, not only one that acts unasked: for an app where what
   *  the agent does without a question costs money. */
  readonly modeInSight?: true
  /**
   * A host with its own stack of layers (the phone's Back closes the top one) is told when a
   * dialog of the ui opens and closes, and how to close it. A hook: called on every render.
   */
  readonly useLayer?: (open: boolean, close: () => void) => void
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
   * updated by its shell): the Event Center and Settings' localixd show it. None where the host
   * keeps none (a browser, a phone).
   */
  readonly keeper?: Keeper
  /** The window is on the computer whose localixd `keeper` keeps, so the page can mend it. */
  readonly keepsThis?: true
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
  /** The page is given no microphone (an editor's panel): the computer records in its place. */
  readonly microphone?: 'computer'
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
