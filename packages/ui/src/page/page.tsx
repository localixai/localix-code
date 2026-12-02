/**
 * Mounts the ui on a page store: reads the store's snapshot through React's external store hook
 * and draws `App` with it, in the place the host said the page is (`data-place` on the root
 * element: the side bar or an editor tab).
 */
import type { Place } from '../host.tsx'
import { App } from '../app.tsx'
import { PLACES } from '../host.tsx'
import { StrictMode, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'

import type { PageStore } from './store.ts'

function Page({ store, place }: { readonly store: PageStore; readonly place: Place }) {
  const snap = useSyncExternalStore(store.subscribe, store.snapshot)
  return <App state={snap.view} route={snap.route} host={store.host} place={place} />
}

/** Where the host drew this page; the side bar when it did not say. */
function placeOf(root: HTMLElement): Place {
  const said = root.dataset['place']
  return PLACES.find((place) => place === said) ?? 'sidebar'
}

export function mount(element: HTMLElement, store: PageStore): void {
  const place = placeOf(document.documentElement)
  createRoot(element).render(
    <StrictMode>
      <Page store={store} place={place} />
    </StrictMode>,
  )
}
