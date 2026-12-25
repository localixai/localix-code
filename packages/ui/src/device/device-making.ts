/**
 * The device being made on a computer (TERM-183), held for the window and not by the tab that asked:
 * a first Linux machine takes minutes, and a tab left and come back to shows it still under way. The
 * tab that asked becomes the device once it is made; why one was not made stands until it is put
 * away or another is asked for.
 */
import type { Made, MadeSystem } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

import type { DevicesPort } from './devices-port.ts'

/** What was asked for, and why it was not made; no reason while it is under way. */
export interface Making {
  readonly os: MadeSystem
  readonly why: string | null
}

interface Store {
  readonly get: () => Making | null
  readonly subscribe: (listener: () => void) => () => void
  readonly set: (making: Making | null) => void
}

function storeOf(): Store {
  let now: Making | null = null
  const listeners = new Set<() => void>()
  return {
    get: () => now,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    set: (making) => {
      now = making
      for (const listener of listeners) listener()
    },
  }
}

const stores = new WeakMap<DevicesPort, Store>()

function storeFor(port: DevicesPort): Store {
  const store = stores.get(port) ?? storeOf()
  stores.set(port, store)
  return store
}

/** What is being made, or was not; the way to make one, which `made` is told of; and to put a
 *  reason away. */
export function useMaking(port: DevicesPort, made: (id: string) => void) {
  const store = storeFor(port)
  const making = useSyncExternalStore(store.subscribe, store.get)
  const ended = (os: MadeSystem, answer: Made): void => {
    if ('id' in answer) made(answer.id)
    store.set('id' in answer ? null : { os, why: answer.why })
  }
  return {
    making,
    make: (os: MadeSystem): void => {
      store.set({ os, why: null })
      void port.create(os).then((answer) => ended(os, answer))
    },
    leave: (): void => store.set(null),
  }
}
