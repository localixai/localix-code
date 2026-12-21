/**
 * The window of one machine, built once, the same on every host (TERM-120: the Mac's, a
 * browser's, the phone's, the dev previews'): the page's store, whose intents go to the machine
 * but for the page's own account acts (`page-acts.ts`); the window's title; the workspace's asks;
 * its tabs and layout under the window's own keys (`window-place.ts`), a tab carried into it put
 * in front; the machine's host (`relay-host.ts`), held among the page's machines where it hears
 * the network and its account's tokens (`machines.ts`); its first `ready`; and the readers the
 * workspace reads the machine by. A host differs only in what it passes here.
 */
import type { Intent, WindowRoute } from '@localix-code/contracts'
import { NO_PLACE } from '@localix-code/contracts'
import type { PageActions, PageClient } from '@localix-code/runtime'
import { consoleLog, workspaceOf } from '@localix-code/runtime'
import type { Scope } from '@localix-code/transport-relay'
import type {
  Carry,
  DocsStore,
  LayoutStore,
  RoutePort,
  PageStore,
  WebPages,
  WorkspaceAsks,
} from '@localix-code/ui'
import {
  createDocsStore,
  PAGE_ROUTE_PORT,
  createLayoutStore,
  createPageStore,
  createWorkspaceAsks,
  followWindowTitle,
  preferences,
} from '@localix-code/ui'

import { version } from '../../package.json' with { type: 'json' }
import { accountLens } from './account-view.ts'
import type { AccountSource } from './account-view.ts'
import { agentWindow } from './agent-window.ts'
import type { Machines } from './machines.ts'
import type { PageActs } from './page-acts.ts'
import { actOf } from './page-acts.ts'
import { devicePages } from './platform/device-pages.ts'
import type { Transport } from './platform/port.ts'
import type { PageReading } from './page-reader.ts'
import type { PageProbes } from './platform/port.ts'
import { machineHost } from './relay-host.ts'
import { keepChat, keepDrafts, keepPlace, keptChat, keptDrafts } from './kept-place.ts'
import { keyed, openCarried, routeOf } from './window-place.ts'
import { memoryPort, openWindowRoute } from './window-route.ts'

/** The version the page says it is to every machine: the app's, from its package.json. */
export const APP_VERSION: string = version

/** Where the window stands (`machine-location.ts`): its machine, its project, its keys' prefix. */
export interface WindowAt {
  readonly id: string
  readonly name: string
  readonly folder: string
  /** The prefix the machine's tabs and layout are kept under. */
  readonly kept: string
  /** No project open: the workspace stands with no folder. */
  readonly closed: boolean
}

export interface MachineWindowDeps {
  readonly at: WindowAt
  /** A new connection to the machine at each attempt. */
  readonly connect: () => Promise<Transport>
  /** Sign Out in the page (`MachineHostDeps.signOut`). */
  readonly signOut: () => void
  /** The page's own account, whose acts stay the page's; none, every act goes to the machine. */
  readonly acts: PageActs | null
  /** The page's own account, shown in the window in place of the machine's (a browser's). */
  readonly shown?: AccountSource
  /** This window among the page's windows: its name and a tab carried into it; none, the first. */
  readonly place?: { readonly name: string | null; readonly carry: Carry | null }
  /** The window has its own folder browser (Open Folder… with no project open). */
  readonly walk?: true
  /** A file was not attached: a phone plays the error's touch. */
  readonly missed?: () => void
  /** The problem's actions the host does beyond Retry (`MachineHostDeps.actions`). */
  readonly actions?: PageActions
  /** The page's machines the host joins, so it hears the network and, under `scope`, the
   *  account's fresh tokens; none for a machine no network stands between (the Mac's own). */
  readonly hub?: { readonly machines: Machines; readonly scope: Scope | null }
  /** Where the tabs and layout are kept: the page's storage, or a test's. */
  readonly storage?: Pick<Storage, 'getItem' | 'setItem'>
  /** The place the page's address named as it opened (`machine-location.ts`), and the tab's
   *  address the window's route is kept in: the page's own, else one in memory (a test). */
  readonly route?: {
    readonly first: WindowRoute
    readonly named: boolean
    readonly port?: RoutePort
  }
  /** The probe in the device's pages, which the agents' hands act through (the Mac's own
   *  window's); the pages themselves are the device's (`device-pages.ts`). */
  readonly probes?: PageProbes
  /** A window read in the background (another computer's projects in the sheet of where the
   *  person works): it follows neither the page's title nor its address and keeps no place, until
   *  the pool turns the page to it (`WarmWindowPool.acquire`). */
  readonly quiet?: true
}

/** What a host's window is drawn from and acts by. */
export interface MachineWindow {
  readonly store: PageStore
  readonly asks: WorkspaceAsks
  readonly docs: DocsStore
  readonly layout: LayoutStore
  readonly host: PageClient
  readonly readers: ReturnType<typeof workspaceOf>
  /** The window's acts: the page's account's own, the rest the machine's. */
  readonly act: (intent: Intent) => void
  /** Where the host's Open Folder… finds the window's folder browser, once drawn. */
  readonly walk: { open: () => void }
  /** The window ends: what it set for the whole page (the pages' stop) is let go. */
  readonly dispose: () => void
  /** Stops the window's active title & route bindings while it stays warm in the background. */
  readonly pause?: () => void
  /** Rebinds the active project's docs store when `WarmWindowPool` switches folders in-place. */
  readonly setDocs?: (next: DocsStore) => void
  /** The device's pages, which the window reads a page chip from; null where it has none. */
  readonly pages: WebPages | null
}

const warn = (text: string) => consoleLog.warn(text)
const noop = (): void => undefined

/** A page as its probe adds to a message: the person's selection, and Agent access. */
const pageReading = (probes: PageProbes): PageReading => ({
  selection: (id, ms) => probes.call(id, 'selection', null, ms),
  agent: () => preferences().agentAccess,
  log: (text) => consoleLog.debug(text),
})

/** Where the window stands, kept for the next start's first frame before the account answers:
 *  its machine, its project's name, and the side's width the person set. */
function keepWhere(
  storage: MachineWindowDeps['storage'] & object,
  at: WindowAt,
  layout: LayoutStore,
) {
  const side = layout.get().side
  keepPlace(storage, {
    machine: at.name,
    project: at.closed ? null : (at.folder.split(/[\\/]/).findLast(Boolean) ?? at.folder),
    ...(side === undefined ? {} : { side }),
  })
}

/** Where the window's route starts: the place the address named, in the page's address; with
 *  none given (a test), the machine alone, in memory. */
function routeParts(deps: MachineWindowDeps) {
  const { route } = deps
  if (route === undefined)
    return { first: { ...NO_PLACE, machine: deps.at.id }, named: false, port: memoryPort() }
  return { first: route.first, named: route.named, port: route.port ?? PAGE_ROUTE_PORT }
}

function openMachineClient(
  deps: MachineWindowDeps,
  at: {
    readonly post: Parameters<typeof machineHost>[0]['post']
    readonly asks: ReturnType<typeof createWorkspaceAsks>
    readonly walk: { open: () => void }
    readonly docs: DocsStore
    readonly pages: ReturnType<typeof devicePages>
    readonly served: () => ReturnType<typeof agentWindow>
  },
): PageClient {
  const { hub } = deps
  const open = () =>
    machineHost({
      connect: deps.connect,
      post: at.post,
      copy: (text) => navigator.clipboard.writeText(text),
      version: APP_VERSION,
      log: consoleLog,
      workspace: { folder: deps.at.folder, ask: at.asks.ask },
      signOut: deps.signOut,
      ...(deps.walk ? { openFolder: () => at.walk.open() } : {}),
      ...(deps.missed ? { missed: deps.missed } : {}),
      ...(deps.actions ? { actions: deps.actions } : {}),
      window: at.served(),
      ...(at.pages ? { pages: { live: at.pages, docs: at.docs } } : {}),
      ...(deps.probes ? { pageReading: pageReading(deps.probes) } : {}),
    })
  return hub ? hub.machines.host(hub.scope, deps.at.id, open) : open()
}

function liveDocsProxy(initial: DocsStore): {
  readonly docs: DocsStore
  readonly set: (next: DocsStore) => void
  readonly stop: () => void
} {
  let current = initial
  const listeners = new Set<() => void>()
  const tell = () => {
    for (const listener of listeners) listener()
  }
  let unsub = current.subscribe(tell)
  return {
    set: (next) => {
      if (next === current) return
      unsub()
      current = next
      unsub = current.subscribe(tell)
      tell()
    },
    stop: () => {
      unsub()
      listeners.clear()
    },
    docs: {
      subscribe: (listener) => {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
      get: (session) => current.get(session),
      every: () => current.every(),
      change: (session, how) => current.change(session, how),
      changeEvery: (how) => current.changeEvery(how),
      remove: (session) => current.remove(session),
      expect: (terminal) => current.expect(terminal),
      keepTerminals: (session, live) => current.keepTerminals(session, live),
    },
  }
}

function windowMeta(deps: MachineWindowDeps) {
  const { at } = deps
  return {
    storage: deps.storage ?? localStorage,
    name: deps.place?.name ?? null,
    carry: deps.place?.carry ?? null,
    folder: at.closed ? null : at.folder,
    docsKey: at.closed ? `${at.kept}.docs` : `${at.kept}.docs.${at.folder}`,
  }
}

export function machineWindow(deps: MachineWindowDeps): MachineWindow {
  const { at } = deps
  const { storage, name, carry, folder, docsKey } = windowMeta(deps)
  const pages = devicePages()
  const intents: { act: (intent: Intent) => void } = { act: () => undefined }
  const chatKey = keyed(`${at.kept}.route.${at.folder}`, name)
  const draftsKey = keyed(`${at.kept}.drafts.${at.folder}`, name)
  const kept = keptChat(storage, chatKey)
  const store = createPageStore({
    post: (intent) => intents.act(intent),
    saved: { route: kept ?? { kind: 'home' }, drafts: keptDrafts(storage, draftsKey) },
    save: (saved) => {
      keepChat(storage, chatKey, saved.route)
      keepDrafts(storage, draftsKey, saved.drafts)
    },
  })
  const lens = deps.shown ? accountLens(deps.shown, (message) => store.receive(message)) : null
  const asks = createWorkspaceAsks()
  const docs = createDocsStore(storage, keyed(docsKey, name), warn)
  openCarried(docs, carry)
  const live = liveDocsProxy(docs)
  const walk = { open: () => undefined as void }
  const releases: (() => void)[] = lens === null ? [live.stop] : [live.stop, lens.stop]
  const stopTitle = deps.quiet ? noop : followWindowTitle(store, folder, at.name)
  releases.push(stopTitle)
  const served = () => {
    const window = agentWindow(
      { store, docs: live.docs, act: (intent) => intents.act(intent) },
      pages && deps.probes ? { pages, probes: deps.probes } : null,
    )
    releases.push(window.release)
    return window
  }
  const postTarget =
    lens?.post ?? ((message: Parameters<PageStore['receive']>[0]) => store.receive(message))
  const host = openMachineClient(deps, {
    post: postTarget,
    asks,
    walk,
    docs: live.docs,
    pages,
    served,
  })
  host.rebindPost?.(postTarget)
  host.setFolder(folder)
  intents.act = actOf(deps.acts, host.act)
  host.act({ type: 'ready' })
  lens?.tell()
  const layout = createLayoutStore(storage, keyed(`${at.kept}.layout.${at.folder}`, name))
  if (!deps.quiet) keepWhere(storage, at, layout)
  const stopRoute = deps.quiet
    ? noop
    : openWindowRoute({ ...routeParts(deps), store, carried: routeOf(carry), kept })
  releases.push(stopRoute)
  return {
    store,
    asks,
    docs,
    layout,
    host,
    readers: workspaceOf(host.request, at.folder, host.project),
    act: intents.act,
    walk,
    setDocs: live.set,
    dispose: () => {
      for (const release of releases.splice(0)) release()
    },
    pause: () => {
      stopTitle()
      stopRoute()
    },
    pages,
  }
}
