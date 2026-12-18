/**
 * The machines of a window of this computer (`this-computer-window.tsx`): this computer first,
 * then the account's other machines, as the browser's account lists them or as the app's own
 * localixd does (`src/host/this-machine-others.ts`). A window on the app's own machine asks the list each time it links; the answer is kept in the app's
 * storage, and every window hears it there (the storage's own event), so the crumbs and the
 * machines screen of each show it at once. The window keeps the machine it opened on.
 */
import type { PageStore } from '@localix-code/ui'
import type { MachinesSlot } from '@localix-code/ui'
import type { Request } from '@localix-code/runtime'
import { consoleLog } from '@localix-code/runtime'
import { useSyncExternalStore } from 'react'

import {
  askAtLinks,
  KEPT,
  keepOthers,
  keptOthers,
  otherEntry,
} from '../src/host/this-machine-others.ts'
import type { Listed, MachineSource } from '../src/host/machine-list.ts'
import { OPENS_AT } from '../src/host/account-place.ts'
import { NO_MACHINES } from '../src/host/machine-list.ts'
import type { MachineAppParts } from '../src/window/machine-app.tsx'
import { MachineApp } from '../src/window/machine-app.tsx'

/** This computer's id in the list. */
export const THIS = 'this-mac'

/** The account's other machines as last kept. */
const othersNow = (): readonly Listed[] => keptOthers(localStorage).map(otherEntry)

/** Asks this Mac's localixd for the account's machines each time the window links to it and
 *  each time the machine's place in its account changes (`askAtLinks`); returns the ask and how
 *  to stop listening. */
export function followOthers(
  store: PageStore,
  request: Request,
): { readonly refresh: () => Promise<void>; readonly stop: () => void } {
  const refresh = () =>
    request('_ai.localix/machines/list', {}).then(
      (answer) => {
        if (keepOthers(localStorage, answer)) told()
      },
      // Not signed in, or the relay refused the account: no other machine to list.
      (error: unknown) => {
        consoleLog.debug(`the account's machines: ${String(error)}`)
        if (keepOthers(localStorage, null)) told()
      },
    )
  const stop = askAtLinks(store, () => void refresh())
  return { refresh, stop }
}

const heard = new Set<() => void>()
let version = 0
const told = () => {
  version += 1
  for (const listener of heard) listener()
}

/** The kept list changed in another window of the app (the storage's own event). */
const other = (event: StorageEvent) => event.key === KEPT && told()

/** A change of the kept list, here or in another window: the storage is listened to while any
 *  screen listens here. */
function subscribe(listener: () => void): () => void {
  if (heard.size === 0) window.addEventListener('storage', other)
  heard.add(listener)
  return () => {
    heard.delete(listener)
    if (heard.size === 0) window.removeEventListener('storage', other)
  }
}

/** The kept list, read again only once it changed, so a screen reads one value per change. */
let cached: { readonly version: number; readonly list: readonly Listed[] } = {
  version: -1,
  list: [],
}
function othersKept(): readonly Listed[] {
  if (cached.version !== version) cached = { version, list: othersNow() }
  return cached.list
}

/** The account's other machines as this Mac's localixd last listed them, and each change. */
export const daemonOthers: MachineSource = { now: othersKept, subscribe }

/** What the window needs of its own machine to make the screen's acts. */
export interface Own {
  /** This computer, first in the list; none where the page has not paired with it. */
  readonly entry: Listed | null
  readonly current: string
  readonly select: (id: string) => void
  readonly request: Request
  readonly forget: (() => Promise<void>) | null
  readonly self: string
  /** The other machines the window lists after this one; none where it lists none. */
  readonly others: MachineSource | null
  /** The window's Localix Account is the page's own, shown with the list (a browser). */
  readonly account: boolean
  /** Brings this device's request to be let in back on screen; none where none goes out. */
  readonly join?: () => void
  /** Takes a computer off the account's list; none where the host cannot. */
  readonly remove?: (id: string) => Promise<'removed' | 'linked'>
}

/** The window with the list as it is now. */
export function ThisComputerApp(props: {
  readonly parts: Omit<MachineAppParts, 'list' | 'machines'>
  readonly own: Own
}) {
  const { own } = props
  const others = own.others ?? NO_MACHINES
  const listed = useSyncExternalStore(others.subscribe, others.now)
  const list: readonly Listed[] = [...(own.entry ? [own.entry] : []), ...listed]
  const { forget } = own
  const machines: MachinesSlot = {
    list,
    current: own.current,
    pick: own.select,
    self: own.self,
    ...(others.refresh ? { refresh: others.refresh } : {}),
    ...(forget && own.current === THIS ? { forget: () => forget() } : {}),
    ...(own.account ? { account: true as const } : {}),
    ...(own.join ? { join: own.join } : {}),
    ...(own.remove ? { remove: own.remove } : {}),
    opensAt: OPENS_AT,
  }
  return <MachineApp parts={{ ...props.parts, list, machines }} />
}
