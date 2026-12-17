/**
 * The window of this computer's machine, for the app and for a browser (`this-computer.tsx`, its
 * This Computer): the app's own localixd where the shell has one (`this-machine`, TERM-120, the
 * Mac's now), else the machine of the account the browser chose. It is the window the Web
 * shows for a machine (`src/window/machine-app.tsx`, the crumbs, the workspace, built by
 * `src/host/machine-window.ts`), its connection carried
 * by the shell over the daemon's socket. The project last open is kept in this window's storage,
 * as the Web keeps it; the machine's projects come from the machine. Each window of the app keeps
 * its own tabs and panes, and opens with a tab torn out of another (`window-place.ts`). Where the shell takes the
 * app's own updates, Settings shows them and About (`app-settings.ts`). The account's other
 * machines are reached through this Mac's localixd and switched to in the crumbs, the machines
 * screen and its key (`this-computer-list.tsx`); each window keeps the one it opened on. The
 * app's own link (`ai.localix.code://settings/remote`, `app-links.ts`) opens the first window on
 * Settings › This Computer.
 */
import type { Intent } from '@localix-code/contracts'
import type { PageClient } from '@localix-code/runtime'
import { consoleLog } from '@localix-code/runtime'
import { followEvents, goTo, routeNow } from '@localix-code/ui'
import type { AppSettings, PageStore } from '@localix-code/ui'
import type { Scope } from '@localix-code/transport-relay'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { followAppLinks } from '../src/host/app-links.ts'
import { inPlaceHere, machineLocation } from '../src/host/machine-location.ts'
import { machineWindow } from '../src/host/machine-window.ts'
import { inPlaceRoutePort, WarmWindowPool } from '../src/host/window-pool.ts'
import type { Machines } from '../src/host/machines.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import { browseOf } from '../src/host/platform/index.ts'
import type { Platform, ThisMachine, Transport } from '../src/host/platform/port.ts'
import type { Listed, MachineSource } from '../src/host/machine-list.ts'
import { carriedOf, windowOf } from '../src/host/window-place.ts'
import { appSettings } from './app-settings.ts'
import { daemonFollower, OtherAccountAsk } from './this-machine-account.tsx'
import type { Own } from './this-computer-list.tsx'
import { followOthers, ThisComputerApp, daemonOthers, THIS } from './this-computer-list.tsx'

/** What the app adds to Settings where the shell takes its updates; none where it takes none. */
function shellSettings(platform: Platform): Promise<AppSettings | null> {
  const { updates } = platform
  if (updates === null) return Promise.resolve(null)
  return appSettings({ shell: updates, browse: browseOf(platform), haptics: false })
}

/** How the window names the computer: the app's `This Mac`, a browser's `This Computer`; and
 *  how a page that paired with it forgets it, where it can. */
interface Named {
  readonly name: string
  readonly detail: string
  readonly forget?: () => Promise<void>
  /** What this device is called on the machine's devices list. */
  readonly self: string
}

const MAC: Named = { name: 'This Mac', detail: 'localixd on this Mac', self: 'This Mac' }

/**
 * What a browser adds (`this-computer.tsx`): its own Localix Account, the side's and Machines',
 * in place of the machine's; the account's machines listed after this computer; and the way to
 * each of them through the relay.
 */
export interface WebSide {
  readonly account: PageAccount
  readonly others: MachineSource
  /** A new connection to the account's machine `id` at each call. */
  readonly reach: (id: string) => () => Promise<Transport>
  /** Signed out on a machine of the account: the page leaves it. */
  readonly left: () => void
  /** The page's machines, which hear the network and, under `scope`, the account's tokens. */
  readonly machines: Machines
  readonly scope: Scope
  /** Brings this browser's request to be let in back on screen (`MachinesSlot.join`). */
  readonly join: () => void
  /** Takes a computer off the account's list (`MachinesSlot.remove`). */
  readonly remove: (id: string) => Promise<'removed' | 'linked'>
}

/** How the window reaches the machine it shows. */
function connectOf(
  machine: ThisMachine | null,
  id: string,
  web: WebSide | null,
): () => Promise<Transport> {
  if (machine !== null && id === THIS) return machine.connect
  if (web !== null) return web.reach(id)
  const other = machine?.other ?? null
  if (machine === null || other === null) throw new Error('no way to this machine')
  return () => other(id)
}

/** Which computer a window is of, and what its page adds. */
export interface ThisSide {
  /** This computer's own localixd; none where the page has not paired with it (a browser). */
  readonly machine: ThisMachine | null
  readonly named?: Named
  readonly web?: WebSide
  /** The account the app signed in to itself (the Mac's), whose account its localixd follows. */
  readonly signed?: PageAccount
}

/** This computer first where it is here, then the account's other machines: a browser's as its
 *  account lists them, the Mac's as its localixd does. */
function listed(side: ThisSide, named: Named, home: string) {
  const { machine, web } = side
  const own: Listed | null =
    machine === null
      ? null
      : { id: THIS, name: named.name, root: home, detail: named.detail, way: 'this' }
  const others = web?.others ?? (machine?.other ? daemonOthers : null)
  return { own, others, list: [...(own ? [own] : []), ...(others?.now() ?? [])] }
}

/** What the platform adds to the window where it has it; its disk only on this computer. */
function platformParts(platform: Platform, here: boolean, app: AppSettings | null) {
  const { keeper, onDisk, newWindow } = platform
  return {
    ...(keeper === null ? {} : { keeper }),
    ...(onDisk === null || !here ? {} : { onDisk }),
    ...(app === null ? {} : { app }),
    ...(newWindow === null ? {} : { newWindow }),
  }
}

/** The probe the agents' hands act in the device's pages through, where the platform has it:
 *  this window's own (the pages themselves are every window's, `device-pages.ts`). */
const probesOf = (platform: Platform) =>
  platform.pageProbes === null ? {} : { probes: platform.pageProbes }

/** The Mac's localixd follows the app's account (signed in once, in the run the person signed
 *  the app in; another one said, not switched). Its page joins the account as every device does, by a person typing its code.
 *  Returns the window's ask to switch, where the app has an account. */
function followSigned(
  signed: PageAccount | undefined,
  store: PageStore,
  act: (intent: Intent) => void,
  browse: (url: string) => Promise<void>,
): ReactNode | null {
  if (signed === undefined) return null
  const email = () => signed.view().email ?? null
  // The daemon's sign-in opens its page in the person's browser, where the account is open.
  const open = (url: string) =>
    void browse(url).catch((error: unknown) => consoleLog.warn(`${url}: ${String(error)}`))
  const elsewhere = daemonFollower({ store, page: email, asked: signed.asked, act, open })
  return <OtherAccountAsk other={elsewhere} page={email() ?? ''} />
}

/** What a browser's page adds to its window: its own account, whose acts stay its own (they
 *  never sign the machine out) and which the window shows in place of the machine's; and the
 *  page's machines, which hear the network and the account's tokens. The app's adds neither. */
const pageDeps = (web: WebSide | undefined) =>
  web
    ? { acts: web.account, shown: web.account, hub: { machines: web.machines, scope: web.scope } }
    : { acts: null }

/** What a browser's page does to the account's computers from the list: its request to the log
 *  brought back, a computer taken off. The app's does neither. */
const webActs = (web: WebSide | undefined) => (web ? { join: web.join, remove: web.remove } : {})

/** A key a new machine joins the account with, made by the machine in use. */
const enrollKeyOf = (request: PageClient['request']) => () =>
  request('_ai.localix/trust/enrollKey', { label: 'Added from Localix Code' }).then(
    (made) => (made as { readonly key: string }).key,
  )

/** The app's own link (a browser's Open Localix Code, `app-links.ts`) opens Settings in the first
 *  window of this Mac's own machine, which the shell brings to the front; another window stays. */
function followLinks(platform: Platform, machine: ThisMachine | null): void {
  if (machine === null || platform.returns === null || windowOf(location.search) !== null) return
  followAppLinks(platform.returns, (settings) => goTo({ ...routeNow(), settings }, 'step'))
}

function buildComputerAppProps(args: {
  readonly platform: Platform
  readonly side: ThisSide
  readonly named: Named
  readonly app: AppSettings | null
  readonly own: Listed | null
  readonly others: ReturnType<typeof listed>['others']
  readonly shown: Listed
  readonly folder: string
  readonly closed: boolean
  readonly openProject: (path: string, chosen?: string) => void
  readonly select: (id: string) => void
  readonly built: ReturnType<typeof machineWindow>
}) {
  const {
    platform,
    side,
    named,
    app,
    own,
    others,
    shown,
    folder,
    closed,
    openProject,
    select,
    built,
  } = args
  const { machine, web } = side
  const { store, host, readers, docs, layout, asks, walk } = built
  const over = followSigned(side.signed, store, host.act, browseOf(platform))
  const refresh =
    shown.id === THIS && !web && machine?.other ? followOthers(store, host.request) : undefined
  const parts = {
    store,
    readers,
    docs,
    layout,
    asks,
    walk,
    agentWindow: true as const,
    folder,
    machine: shown,
    select,
    closed,
    enrollKey: enrollKeyOf(host.request),
    closeProject: () => openProject(''),
    request: host.request,
    openProject,
    ...platformParts(platform, shown.id === THIS, app),
    ...(over === null ? {} : { over }),
  }
  const mine: Own = {
    entry: own,
    current: shown.id,
    select,
    request: host.request,
    forget: named.forget ?? null,
    self: named.self,
    others: others !== null && refresh !== undefined ? { ...others, refresh } : others,
    account: web !== undefined,
    ...webActs(web),
  }
  return { parts, mine }
}

const none = () => () => undefined
const nothing = () => null

function LiveComputerWindow(props: {
  readonly platform: Platform
  readonly side: ThisSide
  readonly named: Named
  readonly home: string
  readonly app: AppSettings | null
}) {
  const { platform, side, named, home, app } = props
  const { machine, web } = side
  const poolRef = useRef<WarmWindowPool | null>(null)
  if (poolRef.current === null) poolRef.current = new WarmWindowPool()
  const [tick, setTick] = useState(0)
  const reroute = useCallback(() => setTick((n) => n + 1), [])
  const windowName = windowOf(location.search)
  const carry = tick === 0 ? carriedOf(location.search) : null

  const othersSource = web?.others ?? (machine?.other ? daemonOthers : null)
  useSyncExternalStore(othersSource?.subscribe ?? none, othersSource?.now ?? nothing)
  const { own, others, list } = listed(side, named, home)
  const {
    machine: shown,
    folder,
    kept,
    closed,
    route,
    openProject,
    select,
  } = machineLocation(list, inPlaceHere(reroute))
  const port = inPlaceRoutePort(reroute)
  const at = { id: shown.id, name: shown.name, folder, kept, closed }
  const built = poolRef.current.acquire({
    at,
    route,
    port,
    windowName,
    hub: web ? { machines: web.machines, scope: web.scope } : undefined,
    create: () =>
      machineWindow({
        at,
        route: { ...route, port },
        connect: connectOf(machine, shown.id, web ?? null),
        signOut: () => undefined,
        ...pageDeps(web),
        place: { name: windowName, carry },
        walk: true,
        ...probesOf(platform),
      }),
  })
  const { store } = built
  useEffect(() => {
    if (platform.notices === null) return undefined
    return followEvents(store, platform.notices)
  }, [platform.notices, store])
  useEffect(() => {
    followLinks(platform, machine)
  }, [platform, machine])
  const { parts, mine } = buildComputerAppProps({
    platform,
    side,
    named,
    app,
    own,
    others,
    shown,
    folder,
    closed,
    openProject,
    select,
    built,
  })
  return <ThisComputerApp parts={parts} own={mine} />
}

/** The window of this computer's machine, once its home is known. A machine whose home cannot be
 *  known (a browser's) starts with no project open, its projects listed. A browser that has not
 *  paired with this computer (`machine` null) shows a machine of its account alone. */
export async function thisComputerWindow(platform: Platform, side: ThisSide): Promise<ReactNode> {
  const { machine } = side
  const named = side.named ?? MAC
  const [found, app] = await Promise.all([machine?.home() ?? null, shellSettings(platform)])
  return (
    <LiveComputerWindow
      platform={platform}
      side={side}
      named={named}
      home={found ?? ''}
      app={app}
    />
  )
}
