/** A page store's state, read in a component and drawn again when it changes. */
import { useSyncExternalStore } from 'react'

import type { PageStore } from '../page/store.ts'

export const usePageSnapshot = (store: PageStore) =>
  useSyncExternalStore(store.subscribe, store.snapshot)
