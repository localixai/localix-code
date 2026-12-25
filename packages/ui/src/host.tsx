/**
 * What the ui needs from the page that mounts it, and nothing of how the page gets it: post an
 * intent, move to another route, keep composer drafts across a reload, and hear the host's
 * one-off messages (mention results, parts to insert, a request for focus, the focused editor). The
 * webview's bridge
 * implements it over `postMessage`; the dev page implements it with a scripted fake.
 */
import type {
  DraftPart,
  HostMessage,
  Intent,
  LinkHit,
  Route,
  Screen,
} from '@localix-code/contracts'
import { createContext, useContext } from 'react'

/**
 * A composer's unsent text and its chips (refs and images, never text), kept per session (or `new`
 * for the home screen).
 */
export interface Draft {
  readonly text: string
  readonly parts: readonly DraftPart[]
  /** Why these words are here again: their message did not go. Said over the field (`said-alert.ts`)
   *  until the draft is sent, or the person hides it. */
  readonly said?: string
}

export const EMPTY_DRAFT: Draft = { text: '', parts: [] }

/**
 * A screen the host asked the page to show over its route (`show`), counted so the same screen
 * asked again is a new ask. It is kept with the route, so the two are drawn in one pass in the
 * order they came: a route told just before it does not shut it.
 */
export interface AskedScreen {
  readonly screen: Screen
  readonly n: number
}

/**
 * The host's messages that are not state: they go to whoever listens. `editor` is the one that
 * lasts: a listener that joins later hears the current editor at once.
 */
export type Signal = Exclude<HostMessage, { readonly type: 'ops' | 'route' }>

/**
 * Which paths written in the transcript are files, asked of the host in one batch a frame and
 * remembered by folder and text. `read` asks on the first call and is undefined until the host
 * answered; then the hit (its `path` null when the text is no file here).
 */
export interface LinkSource {
  readonly read: (base: string | null, text: string) => LinkHit | undefined
  /** Hears that answers came, until the returned function is called. */
  readonly subscribe: (listener: () => void) => () => void
}

export interface UiHost {
  readonly post: (intent: Intent) => void
  /** Show another route: the page keeps it, tells the host, and draws it. */
  readonly navigate: (route: Route) => void
  readonly readDraft: (key: string) => Draft
  readonly writeDraft: (key: string, draft: Draft) => void
  /** The key of the draft in front: the open chat's, or the new chat's. Absent, with
   *  `followDrafts`, where nothing beside the composer reads a draft. */
  readonly draftKey?: () => string
  /** Calls `heard` as a draft or the chat in front changes; the returned call stops it. */
  readonly followDrafts?: (heard: () => void) => () => void
  /** Hears signals until the returned function is called. */
  readonly listen: (listener: (signal: Signal) => void) => () => void
  /** Hands listeners a signal as if the host sent it: Add to Chat on a link puts it in the composer. */
  readonly signal: (signal: Signal) => void
  readonly links: LinkSource
}

/** Where the page is drawn: the side bar, or an editor tab of its own. */
export const PLACES = ['sidebar', 'editor'] as const
export type Place = (typeof PLACES)[number]

const HostContext = createContext<UiHost | null>(null)
const PlaceContext = createContext<Place>('sidebar')

export const HostProvider = HostContext.Provider
export const PlaceProvider = PlaceContext.Provider

export function useHost(): UiHost {
  const host = useContext(HostContext)
  if (!host) throw new Error('useHost: the ui was mounted without a host')
  return host
}

/** The host when mounted inside a `HostProvider`, or null in isolated primitives/tests. */
export function useOptionalHost(): UiHost | null {
  return useContext(HostContext)
}

export function usePlace(): Place {
  return useContext(PlaceContext)
}
