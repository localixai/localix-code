/**
 * Where a window of a machine stands (TERM-120): the machine and project of this tab, restored
 * by its address (the window's route in the fragment, `window-route.ts` of the contracts) and the
 * page's storage. Addresses carry only opaque keys: a project's, minted the first time it opens.
 * No project open (a browser that cannot know the machine's home) carries none, and a key this
 * browser never minted (an address from another browser, or a kept one forgotten) is dropped, the
 * window starting where the machine starts. The rest of the place the address names (the chat in
 * front, Settings) is the window's (`window-route.ts` here); an address in the old form
 * (`?machine=…&project=…&chat=…`) is read once and written in the new one, so an old link still
 * opens. Choosing another machine or project goes to an address that names it, which loads the
 * page anew there, the place inside the window left behind; a chat chosen with no project open
 * goes with its project's address.
 *
 * An address that names no machine opens the one this device used last while it can be reached;
 * else one that is ready; one that cannot be reached only when none is (then the one used last,
 * so what the window says is about the computer the person knows). A machine the address names
 * is opened as it is, reachable or not: its window says why it waits, and offers one that is
 * ready (`home/machine-wait.tsx`).
 */
import type { ComputerState, WindowRoute } from '@localix-code/contracts'
import {
  answersNow,
  isRouteId,
  NO_PLACE,
  readRoute,
  sessionId,
  writeRoute,
} from '@localix-code/contracts'

import type { WindowAt } from './machine-window.ts'

/** The old address's parts that named a place, read once and written in the fragment. */
const OLD_PARTS = ['machine', 'project', 'chat'] as const

/** The place the address names: its route, or the old form's parts; null for none. */
function namedIn(url: URL): WindowRoute | null {
  const route = readRoute(url.hash)
  const [machine = null, project = null, chat = null] = OLD_PARTS.map((part) =>
    url.searchParams.get(part),
  )
  for (const part of OLD_PARTS) url.searchParams.delete(part)
  if (route !== null || (machine ?? project ?? chat) === null) return route
  // The old form's values are outside input too: each must be what an address's id may hold.
  if ([machine, project, chat].some((value) => value !== null && !isRouteId(value))) return null
  return { ...NO_PLACE, machine, project, chat: chat === null ? null : sessionId(chat) }
}

/** The place inside the window the address names, where it named this machine (or none); another
 *  machine's is left behind. */
const insideOf = (named: WindowRoute | null, machine: string): WindowRoute | null =>
  named !== null && (named.machine === machine || named.machine === null) ? named : null

/** The project key the address names; empty for none. */
const projectOf = (named: WindowRoute | null): string => named?.project ?? ''

/** The prefix every place is kept under. It names the page's first builds, a preview: a person's
 *  open projects, tabs and layouts live under it, so it stays as it was. */
const KEPT = 'localix.preview'

/** What the window's place is read from and written to: the page's own, or a test's. */
export interface Here {
  readonly href: string
  readonly storage: Pick<Storage, 'getItem' | 'setItem'>
  /** Shows `url` as the tab's address, in place of the one it opened at. */
  readonly replace: (url: URL) => void
  /** Leaves for `url`: the window opens again there. */
  readonly go: (url: URL) => void
  /** A new opaque key for a project's address. */
  readonly mint: () => string
}

/** The page's own address, storage and history (full reload fallback). */
const pageHere = (): Here => ({
  href: location.href,
  storage: localStorage,
  replace: (url) => history.replaceState(history.state, '', url),
  // Only the fragment changes, which moves within the page: the page loads anew there.
  go: (url) => {
    location.assign(url)
    location.reload()
  },
  mint: () => crypto.randomUUID(),
})

/** In-place page history: pushes the new fragment without reloading so warm machines stay live. */
export const inPlaceHere = (onNavigate: () => void): Here => ({
  ...pageHere(),
  go: (url) => {
    history.pushState(null, '', url)
    onNavigate()
  },
})

/** The page started again on the machine `id`, its last project, wherever the window stands now
 *  (a machine just made, which the page's list does not hold yet). */
export function startOnMachine(id: string, here: Pick<Here, 'href' | 'go'> = pageHere()): void {
  const url = new URL(here.href)
  url.hash = writeRoute({ ...NO_PLACE, machine: id })
  here.go(url)
}

type Machine = {
  readonly id: string
  readonly name: string
  readonly root: string
  /** An account's computer's state; none for a machine the page reaches by itself. */
  readonly state?: ComputerState
}

/** The machine a window opens when its address names none, by the rule above; `last` is the id
 *  this device used last, if any. */
function startOf<T extends Machine>(machines: readonly T[], first: T, last: string | null): T {
  const used = machines.find((item) => item.id === last)
  if (used && answersNow(used.state)) return used
  return machines.find((item) => answersNow(item.state)) ?? used ?? first
}

/** The machine this device used last: kept under the key of the list's first machine as the
 *  page has always kept it, else under any machine's, since the account's list comes in no order
 *  and its first may be another this time. */
function lastUsed(machines: readonly Machine[], storage: Here['storage']): string | null {
  for (const item of machines) {
    const kept = storage.getItem(`${KEPT}.active.${item.id}`)
    if (kept !== null) return kept
  }
  return null
}

/** The prefix a machine's project, its addresses and its tabs are kept under. */
export const keptOf = (machine: string): string => `${KEPT}.project.${machine}`

function hasNamedPlace(inside: WindowRoute | null): boolean {
  if (inside === null) return false
  return inside.project !== null || inside.chat !== null || inside.settings !== null
}

export function machineLocation<T extends Machine>(
  machines: readonly T[],
  here: Here = pageHere(),
) {
  const [first] = machines
  if (!first) throw Error('No machine to show')
  const { storage } = here
  const active = `${KEPT}.active.${first.id}`
  const url = new URL(here.href)
  const named = namedIn(url)
  const asked = machines.find((item) => item.id === named?.machine)
  const machine =
    asked ?? startOf(machines, first, storage.getItem(active) ?? lastUsed(machines, storage))
  const kept = keptOf(machine.id)
  const pathKey = (id: string) => `${kept}.ref.${id}`
  const last = storage.getItem(pathKey(projectOf(named))) ?? storage.getItem(kept) ?? machine.root
  /** Keeps `path` as the project of the machine kept under `under`, and the key its address
   *  names it by. */
  const remember = (path: string, under = kept): string | null => {
    storage.setItem(under, path)
    if (path === '') return null
    const byPath = `${under}.address.${path}`
    const id = storage.getItem(byPath) ?? here.mint()
    storage.setItem(byPath, id)
    storage.setItem(`${under}.ref.${id}`, path)
    return id
  }
  const place = (route: WindowRoute) => {
    url.hash = writeRoute(route)
    return url
  }
  storage.setItem(active, machine.id)
  const project: WindowRoute = { ...NO_PLACE, machine: machine.id, project: remember(last) }
  const inside = insideOf(named, machine.id)
  const firstRoute = { ...project, chat: inside?.chat ?? null, settings: inside?.settings ?? null }
  if (place(firstRoute).toString() !== here.href) here.replace(url)
  function select(id: string) {
    here.go(place({ ...NO_PLACE, machine: id }))
  }
  /** Opens the project at `path`, the chat `chosen` in front of it where given. */
  function openProject(path: string, chosen?: string) {
    const chat = chosen === undefined ? null : sessionId(chosen)
    here.go(place({ ...project, project: remember(path), chat }))
  }
  /** Opens the project at `path` on the machine `id`, turning the window to it. */
  function openOn(id: string, path: string) {
    if (id === machine.id) return openProject(path)
    here.go(place({ ...NO_PLACE, machine: id, project: remember(path, keptOf(id)) }))
  }
  const route = { first: firstRoute, named: hasNamedPlace(inside) }
  const { id, name } = machine
  const at: WindowAt = { id, name, folder: last || machine.root, kept, closed: last === '' }
  return {
    machine,
    at,
    route,
    select,
    openProject,
    openOn,
  }
}
