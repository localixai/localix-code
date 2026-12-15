/**
 * Mounts the ui on a page store: reads the store's snapshot through React's external store hook
 * and draws `App` with it, in the place the host said the page is (`data-place` on the root
 * element: the side bar or an editor tab).
 */
import type { Place } from '../host.tsx'
import type { Slots } from '../slots.tsx'
import { App } from '../app.tsx'
import { PLACES } from '../host.tsx'
import { UiScope } from '../scope.tsx'
import type { ReactNode } from 'react'
import { StrictMode, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'

import type { PageStore } from './store.ts'

/** The chat page on `store`, drawn in the tree of a host that lays out more around it. */
export function Page({
  store,
  place,
  slots,
}: {
  readonly store: PageStore
  readonly place: Place
  readonly slots: Slots
}) {
  const snap = useSyncExternalStore(store.subscribe, store.snapshot)
  return (
    <App
      state={snap.view}
      route={snap.route}
      asked={snap.asked}
      host={store.host}
      place={place}
      slots={slots}
    />
  )
}

/** Where the host drew this page; the side bar when it did not say. */
export function placeOf(root: HTMLElement): Place {
  const said = root.dataset['place']
  return PLACES.find((place) => place === said) ?? 'sidebar'
}

/**
 * Part of the ui a host draws outside the chat (a workspace's side), on the same store: it reads
 * the one host and state the chat reads, in the page's place.
 */
export function PageScope({
  store,
  slots,
  children,
}: {
  readonly store: PageStore
  /** The host's own widgets for what is drawn in this scope (the agents page's offer). */
  readonly slots?: Slots
  readonly children: ReactNode
}) {
  const snap = useSyncExternalStore(store.subscribe, store.snapshot)
  return (
    <UiScope
      state={snap.view}
      host={store.host}
      place={placeOf(document.documentElement)}
      {...(slots ? { slots } : {})}
    >
      {children}
    </UiScope>
  )
}

/** Draws the ui with `store` in `element`; `slots` are the host's own widgets, where it has any. */
export function mount(element: HTMLElement, store: PageStore, slots: Slots = {}): void {
  const place = placeOf(document.documentElement)
  createRoot(element).render(
    <StrictMode>
      <Page store={store} place={place} slots={slots} />
    </StrictMode>,
  )
}
