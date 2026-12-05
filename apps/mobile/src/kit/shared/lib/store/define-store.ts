/**
 * Defining a store, and keeping its persisted part on the device.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/lib/store/define-store.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import type { z } from 'zod'
import { create, type StateCreator, type StoreApi, type UseBoundStore } from 'zustand'
import { shallowEqual } from '../shallow-equal.ts'
import { createPersisted } from '../storage.ts'
import { registerState } from './registry.ts'

/** What of a store is kept on the device, and how a stored copy is laid over the initial state. */
interface PersistSpec<S, P> {
  /** Raised on every breaking change of `P`; another version reads as nothing stored. */
  readonly version: number
  readonly schema: z.ZodType<P>
  /**
   * Exactly the persisted fields (rule S-P3): anything else can never reach storage. `undefined`
   * keeps nothing: the stored copy is removed.
   */
  readonly partialize: (state: S) => P | undefined
  /** The state to start from given a stored copy; `initial` carries the actions. */
  readonly merge: (stored: P, initial: S) => S
  readonly debounceMs?: number
}

export interface StoreSpec<S, P> {
  /** Kebab-case, unique; also the storage name. */
  readonly name: string
  readonly scope: 'app' | 'account'
  readonly state: StateCreator<S>
  readonly persist?: PersistSpec<S, P>
}

/** A store: the zustand hook (always called with a selector, rule S-S3) and its api. */
export type Store<S> = UseBoundStore<StoreApi<S>>

/** Keeps a store's persisted part in storage and adopts what another tab writes. */
function persistStore<S, P>(spec: StoreSpec<S, P>, store: Store<S>, persist: PersistSpec<S, P>) {
  const storage = createPersisted({
    scope: spec.scope,
    name: spec.name,
    version: persist.version,
    schema: persist.schema,
    debounceMs: persist.debounceMs,
  })
  const initial = store.getInitialState()
  let written: P | undefined
  let quiet = false
  const adopt = (stored: P | undefined): void => {
    quiet = true
    written = stored
    store.setState(stored === undefined ? initial : persist.merge(stored, initial), true)
    quiet = false
  }
  store.subscribe((state) => {
    if (quiet) return
    const next = persist.partialize(state)
    if (shallowEqual(next, written)) return
    written = next
    storage.write(next)
  })
  return { storage, hydrate: () => adopt(storage.read()), adopt }
}

/**
 * Creates an `app` or `account` store and registers it (docs/STATE.md, k.2). The only way to
 * make a store (rule S-S1); it is reset by `resetAccountState()` when its scope is `account`.
 */
export function defineStore<S, P = never>(spec: StoreSpec<S, P>): Store<S> {
  const store = create<S>()(spec.state)
  const initial = store.getInitialState()
  const persisted = spec.persist ? persistStore(spec, store, spec.persist) : undefined
  persisted?.hydrate()
  const reset = (): void => {
    if (persisted) persisted.hydrate()
    else store.setState(initial, true)
  }
  registerState({
    name: spec.name,
    scope: spec.scope,
    reset,
    probe: () => store.setState((state) => ({ ...state }), true),
    holds: () => store.getState() !== initial,
    ...(persisted
      ? {
          storageKey: () => persisted.storage.key(),
          sync: () =>
            persisted.storage.onForeignChange((entry, value) => {
              if (entry === undefined) persisted.adopt(value)
            }),
        }
      : {}),
  })
  return store
}
