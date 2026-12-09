/**
 * The page's state and its side of the bridge, apart from where messages come from: the view
 * state (kept by the same reducer as the host's), the route, composer drafts, and the signals the
 * ui listens to. The host's messages are applied as they come, and the page is told at most once
 * a frame, so a fast stream of `item.append` costs one render per frame. `main.tsx` connects it
 * to the editor; the dev page connects it to a fake host.
 */
import type { HostMessage, Intent, Route, ViewState } from '@localix-code/contracts'
import type { Draft, UiHost } from '../host.tsx'
import { EMPTY_DRAFT } from '../host.tsx'
import { applyAll, EMPTY_STATE } from '@localix-code/view'

import { createLinkCache } from './links.ts'
import { createSignals } from './signals.ts'

/** What the page keeps across a reload of the webview. */
export interface Saved {
  readonly route: Route
  readonly drafts: Readonly<Record<string, Draft>>
  /** Page preferences by name; absent in a state saved before they existed. */
  readonly flags?: Readonly<Record<string, boolean>>
}

interface Snapshot {
  readonly view: ViewState
  readonly route: Route
}

export interface PageStore {
  readonly host: UiHost
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => Snapshot
  readonly receive: (message: HostMessage) => void
}

export interface StoreOptions {
  readonly post: (intent: Intent) => void
  readonly saved: Saved | null
  readonly save: (saved: Saved) => void
}

/** How long drafts wait after the last keystroke before they are saved. */
const SAVE_DELAY = 300

type Receivers = {
  readonly [K in HostMessage['type']]: (message: Extract<HostMessage, { type: K }>) => void
}

export function createPageStore({ post, saved, save }: StoreOptions): PageStore {
  let snap: Snapshot = { view: EMPTY_STATE, route: saved?.route ?? { kind: 'home' } }
  let drafts: Record<string, Draft> = { ...saved?.drafts }
  let flags: Record<string, boolean> = { ...saved?.flags }
  const listeners = new Set<() => void>()
  const signals = createSignals()
  let frame: number | null = null
  let saving: ReturnType<typeof setTimeout> | undefined
  const links = createLinkCache(post)

  const notify = () => {
    if (frame !== null) return
    frame = requestAnimationFrame(() => {
      frame = null
      for (const listener of listeners) listener()
    })
  }
  const persist = () => save({ route: snap.route, drafts, flags })
  const signal = signals.send
  const setRoute = (route: Route) => {
    snap = { ...snap, route }
    persist()
    notify()
  }

  const receivers: Receivers = {
    ops: (message) => {
      snap = { ...snap, view: applyAll(snap.view, message.ops) }
      notify()
    },
    route: (message) => setRoute(message.route),
    mentions: (message) => signal(message),
    insert: (message) => signal(message),
    focus: (message) => signal(message),
    editor: (message) => signal(message),
    sight: (message) => signal(message),
    tips: (message) => signal(message),
    icons: (message) => signal(message),
    launch: (message) => signal(message),
    picked: (message) => signal(message),
    show: (message) => signal(message),
    setup: (message) => signal(message),
    links: (message) => {
      links.receive(message)
      signal(message)
    },
  }

  const host: UiHost = {
    post,
    navigate: (route) => {
      setRoute(route)
      post({ type: 'route', route })
    },
    readDraft: (key) => drafts[key] ?? EMPTY_DRAFT,
    writeDraft: (key, draft) => {
      drafts = { ...drafts, [key]: draft }
      clearTimeout(saving)
      saving = setTimeout(persist, SAVE_DELAY)
    },
    readFlag: (key) => flags[key] ?? false,
    writeFlag: (key, value) => {
      flags = { ...flags, [key]: value }
      persist()
    },
    listen: signals.listen,
    signal,
    links: { read: links.read, subscribe: links.subscribe },
  }

  return {
    host,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => snap,
    receive: (message) => {
      const receive = receivers[message.type] as (message: HostMessage) => void
      receive(message)
    },
  }
}
