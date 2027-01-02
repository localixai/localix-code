/**
 * The page of the window over other apps, drawn into its root: the window (`spot-window.tsx`) in
 * the scope every part of the ui stands in, over the page's own store. What it posts goes by its
 * talk, which knows what was asked where.
 */
import type { ViewState } from '@localix-code/contracts'
import { StrictMode, useMemo, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'

import type { UiHost } from '../../host.tsx'
import type { PageStore } from '../../page/store.ts'
import { UiScope } from '../../scope.tsx'
import type { Slots } from '../../slots.tsx'
import type { SpotPort } from './spot-port.ts'
import type { SpotTalk } from './spot-talk.ts'
import { SpotWindow } from './spot-window.tsx'

interface SpotParts {
  readonly store: PageStore
  readonly talk: SpotTalk
  readonly port: SpotPort
  /** The computer records in the page's place, where this is no window of its own (the catalogue). */
  readonly microphone?: 'computer'
}

/** There is no editor nor terminal of its own under the window. */
const isNoEditors = (intent: string): boolean => !intent.startsWith('code.')

const withNoEditor = (view: ViewState): ViewState => ({
  ...view,
  host: { ...view.host, intents: view.host.intents.filter(isNoEditors) },
})

const SLOTS: Slots = { pickerOverComposer: true }

function SpotPage({ store, talk, port, microphone }: SpotParts) {
  const { view: told } = useSyncExternalStore(store.subscribe, store.snapshot)
  const view = useMemo(() => withNoEditor(told), [told])
  const host = useMemo<UiHost>(() => ({ ...store.host, post: talk.post }), [store, talk])
  const slots = useMemo<Slots>(
    () => (microphone === undefined ? SLOTS : { ...SLOTS, microphone }),
    [microphone],
  )
  return (
    <UiScope state={view} host={host} place="sidebar" slots={slots}>
      <SpotWindow talk={talk} port={port} view={view} />
    </UiScope>
  )
}

/** Draws it until the returned call. */
export function mountSpot(root: HTMLElement, parts: SpotParts): () => void {
  const at = createRoot(root)
  at.render(
    <StrictMode>
      <SpotPage {...parts} />
    </StrictMode>,
  )
  return () => at.unmount()
}
