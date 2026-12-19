/**
 * A page store's state, read in a component and drawn again when it changes: whole snapshot
 * (`usePageSnapshot`) or a selected slice compared shallowly (`usePageSelector`) so components
 * ignore unrelated ops such as streaming transcript chunks.
 */
import { useCallback, useRef, useSyncExternalStore } from 'react'

import type { PageStore } from '../page/store.ts'

export type PageSnapshot = ReturnType<PageStore['snapshot']>

export const usePageSnapshot = (store: PageStore) =>
  useSyncExternalStore(store.subscribe, store.snapshot)

/** Shallow equality for primitives, arrays, and plain records. */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, at) => Object.is(item, b[at]))
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  if (keys.length !== Object.keys(right).length) return false
  return keys.every((key) => Object.hasOwn(right, key) && Object.is(left[key], right[key]))
}

/** Subscribes to a derived slice of `store`, re-rendering only when `equal` says it changed. */
export function usePageSelector<T>(
  store: PageStore,
  select: (snap: PageSnapshot) => T,
  equal: (a: T, b: T) => boolean = shallowEqual,
): T {
  const latest = useRef({ select, equal })
  latest.current = { select, equal }
  const cache = useRef<{
    readonly store: PageStore
    readonly snap: PageSnapshot
    readonly select: (snap: PageSnapshot) => T
    readonly value: T
  } | null>(null)
  const read = useCallback((): T => {
    const snap = store.snapshot()
    const { select: pick, equal: same } = latest.current
    const prev = cache.current
    if (prev !== null && prev.store === store && prev.snap === snap && prev.select === pick)
      return prev.value
    const next = pick(snap)
    if (prev !== null && prev.store === store && same(prev.value, next)) {
      cache.current = { store, snap, select: pick, value: prev.value }
      return prev.value
    }
    cache.current = { store, snap, select: pick, value: next }
    return next
  }, [store])
  return useSyncExternalStore(store.subscribe, read)
}
