/**
 * The place a window shows (`WindowRoute` of the contracts), held from the page's address: the host
 * starts it from the address it opened at (`startRoute`), every move writes it (`goTo`: a step a
 * person can go Back from is an entry of its own, a change in place is written over the entry the
 * page stands on), and Back or Forward put the window where the entry it arrives at names. What
 * shows Settings (`side-stack.tsx`, `home/settings-at.ts`) reads it here, so nothing keeps a second
 * copy of the place. Going up from a step (`goUp`) is the tab's own Back where this page made the
 * step, so the history stays as the person walked it; an entry it did not make (one from before a
 * reload) is written over instead, so Back never leaves the page by an entry it did not make. An
 * entry naming another machine or project is another window: the page loads it. A host with no
 * address of its own (a test, the extensions' pages) gives no port: the place is kept in memory.
 */
import type { WindowRoute } from '@localix-code/contracts'
import { NO_PLACE, readRoute, writeRoute } from '@localix-code/contracts'

import { afterBack, depthOf, phoneSteppingBack } from './phone-back.ts'

/** The tab's address and history, as the router reads and writes them. */
export interface RoutePort {
  /** The address's fragment now, with its `#`; empty for none. */
  readonly read: () => string
  /** The state of the entry the page stands on. */
  readonly state: () => unknown
  /** A new entry at `address`, after the one the page stands on. */
  readonly push: (address: string, state: object) => void
  /** Writes `address` over the entry the page stands on. */
  readonly replace: (address: string, state: object) => void
  readonly back: () => void
  /** Loads the page anew at its address: another window. */
  readonly reload: () => void
  /** Calls `heard` as Back or Forward arrives at another entry; the returned call stops it. */
  readonly listen: (heard: () => void) => () => void
}

/** How the page's own entries are marked: by which load made them, and how many steps up. */
interface Marks {
  readonly lxLoad?: string
  readonly lxIndex?: number
}

let route: WindowRoute = NO_PLACE
/** Which start of the route this is: a window that follows it stops once another starts. */
let started = 0
let port: RoutePort | null = null
let stopListening = () => undefined as void
/** This load of the page, which the entries it makes carry. */
const load = Math.random().toString(36).slice(2)
const listeners = new Set<() => void>()

function tell(): void {
  for (const listener of listeners) listener()
}

const marksOf = (state: unknown): Marks & Record<string, unknown> =>
  typeof state === 'object' && state !== null ? (state as Marks & Record<string, unknown>) : {}

/** The window's place now. */
export const routeNow = (): WindowRoute => route

/** Which start of the route stands now (`startRoute`); another start or a stop ends it. */
export const routeStart = (): number => started

/** Whether the place is held in the page's address (else in memory alone). */
export const routeHeld = (): boolean => port !== null

/** Calls `listener` at each change of the place; the returned call stops it. */
export function followRoute(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Back or Forward arrived: the window goes where the entry names. */
function arrived(): void {
  if (port === null) return
  // A step back of the page's own, a phone's layer shutting: a place written while the history
  // stood on the layer's entry (a chat opened from the drawer) is not on the one under it yet.
  if (phoneSteppingBack()) return port.replace(writeRoute(route), marksOf(port.state()))
  const named = readRoute(port.read())
  const next = named ?? { ...NO_PLACE, machine: route.machine, project: route.project }
  if (next.machine !== route.machine || next.project !== route.project) return port.reload()
  // An entry of the phone's own layers (the drawer, a sheet) names the place it was made over.
  if (writeRoute(next) === writeRoute(route)) return
  route = next
  tell()
}

/** Starts the window at `first`, written over the entry the page opened on, and follows the tab. */
export function startRoute(tab: RoutePort, first: WindowRoute): void {
  stopRoute()
  started += 1
  port = tab
  route = first
  const { lxLoad: _load, lxIndex: _index, ...kept } = marksOf(tab.state())
  tab.replace(writeRoute(first), { ...kept, lxLoad: load, lxIndex: 0 })
  stopListening = tab.listen(arrived)
  tell()
}

/** Stops following the tab; the place goes back to none (a test's end, a window's). */
export function stopRoute(): void {
  stopListening()
  stopListening = () => undefined
  started += 1
  port = null
  route = NO_PLACE
  tell()
}

/** Moves the window to `next`: a `step` the person can go Back from, or a change in `place`. */
export function goTo(next: WindowRoute, how: 'step' | 'place'): void {
  // A step asked for from a phone's sheet as it shuts (Plan Usage from the usage sheet, Settings
  // from a menu) waits for the sheet to give its own step of the history back first: else the
  // step lands under the sheet's, and Back from it leaves the page (`phone-back.ts`).
  // Read where `afterBack` reads it, the page's own history, so the two never disagree.
  if (how === 'step' && port !== null && depthOf(globalThis.history?.state) > 0) {
    afterBack(() => goTo(next, how))
    return
  }
  if (port !== null) {
    const marks = marksOf(port.state())
    const address = writeRoute(next)
    if (how === 'step') port.push(address, { lxLoad: load, lxIndex: (marks.lxIndex ?? 0) + 1 })
    else port.replace(address, marks)
  }
  route = next
  tell()
}

/** Goes to `next` wherever it is, a step the person can go Back from: another machine or project
 *  is another window, which the page loads. */
export function goAcross(next: WindowRoute): void {
  if (next.machine === route.machine && next.project === route.project) return goTo(next, 'step')
  if (port === null) return
  const { lxIndex = 0 } = marksOf(port.state())
  port.push(writeRoute(next), { lxLoad: load, lxIndex: lxIndex + 1 })
  port.reload()
}

/** Goes up from a step to `next`: the tab's Back where this page made the step, else a write. */
export function goUp(next: WindowRoute): void {
  const marks = port === null ? {} : marksOf(port.state())
  if (port !== null && marks.lxLoad === load && (marks.lxIndex ?? 0) > 0) return port.back()
  goTo(next, 'place')
}

/** The page's own address and history. */
export const PAGE_ROUTE_PORT: RoutePort = {
  read: () => location.hash,
  state: () => history.state as unknown,
  push: (address, state) => history.pushState(state, '', address || pageBase()),
  replace: (address, state) => history.replaceState(state, '', address || pageBase()),
  back: () => history.back(),
  reload: () => location.reload(),
  listen: (heard) => {
    // Heard ahead of the phone's layers, which count their step back as done when it arrives
    // (`phone-back.ts`): the window may be started before them or after.
    addEventListener('popstate', heard, { capture: true })
    return () => removeEventListener('popstate', heard, { capture: true })
  },
}

/** The page's address with no fragment. */
const pageBase = (): string => `${location.pathname}${location.search}`
