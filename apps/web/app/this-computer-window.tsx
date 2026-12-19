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
import type { PageClient } from '@localix-code/runtime'
import type { AppSettings } from '@localix-code/ui'
import type { Scope } from '@localix-code/transport-relay'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { inPlaceHere, machineLocation } from '../src/host/machine-location.ts'
import { machineWindow } from '../src/host/machine-window.ts'
import { inPlaceRoutePort, WarmWindowPool } from '../src/host/window-pool.ts'
import type { Machines } from '../src/host/machines.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import { browseOf } from '../src/host/platform/index.ts'
import type { Platform, ThisMachine, Transport } from '../src/host/platform/port.ts'
import type { Listed, MachineSource } from '../src/host/machine-list.ts'
import { carriedOf, windowOf } from '../src/host/window-place.ts'
import type { OwnedAppSettings } from './app-settings.ts'
import { appSettings } from './app-settings.ts'
import { OtherAccountAsk } from './this-machine-account.tsx'
import {
  useOthersFollower,
  useSignedFollower,
  useWindowSubscriptions,
} from './this-computer-hooks.ts'
import type { Own } from './this-computer-list.tsx'
import { ThisComputerApp, daemonOthers, THIS } from './this-computer-list.tsx'

/** What the app adds to Settings where the shell takes its updates; none where it takes none. */
function shellSettings(platform: Platform): Promise<OwnedAppSettings | null> {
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
  /** Desktop-host machines hub so local windows hear wake/network events like browser windows. */
  readonly machines?: Machines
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

const pageDeps = (side: ThisSide) => {
  if (side.web) {
    return {
      acts: side.web.account,
      shown: side.web.account,
      hub: { machines: side.web.machines, scope: side.web.scope },
    }
  }
  return side.machines
    ? { acts: null, hub: { machines: side.machines, scope: null } }
    : { acts: null }
}

const webActs = (web: WebSide | undefined) => (web ? { join: web.join, remove: web.remove } : {})

const enrollKeyOf = (request: PageClient['request']) => () =>
  request('_ai.localix/trust/enrollKey', { label: 'Added from Localix Code' }).then(
    (made) => (made as { readonly key: string }).key,
  )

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
  readonly over: ReactNode | null
  readonly refresh: (() => Promise<void>) | undefined
}) {
  const { platform, side, named, app, own, others, shown, folder, closed, built, over, refresh } =
    args
  const { store, host, readers, docs, layout, asks, walk } = built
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
    select: args.select,
    closed,
    enrollKey: enrollKeyOf(host.request),
    closeProject: () => args.openProject(''),
    request: host.request,
    openProject: args.openProject,
    ...platformParts(platform, shown.id === THIS, app),
    ...(over === null ? {} : { over }),
  }
  const mine: Own = {
    entry: own,
    current: shown.id,
    select: args.select,
    request: host.request,
    forget: named.forget ?? null,
    self: named.self,
    others: others !== null && refresh !== undefined ? { ...others, refresh } : others,
    account: side.web !== undefined,
    ...webActs(side.web),
  }
  return { parts, mine }
}

const none = () => () => undefined
const nothing = () => null

function acquireComputer(
  pool: WarmWindowPool,
  platform: Platform,
  side: ThisSide,
  at: {
    readonly located: ReturnType<typeof machineLocation<Listed>>
    readonly port: ReturnType<typeof inPlaceRoutePort>
    readonly windowName: string | null
    readonly carry: ReturnType<typeof carriedOf>
  },
) {
  const { located, port, windowName, carry } = at
  const where = {
    id: located.machine.id,
    name: located.machine.name,
    folder: located.folder,
    kept: located.kept,
    closed: located.closed,
  }
  const hub = side.web
    ? { machines: side.web.machines, scope: side.web.scope }
    : side.machines
      ? { machines: side.machines, scope: null }
      : undefined
  return pool.acquire({
    at: where,
    route: located.route,
    port,
    windowName,
    hub,
    create: () =>
      machineWindow({
        at: where,
        route: { ...located.route, port },
        connect: connectOf(side.machine, located.machine.id, side.web ?? null),
        signOut: () => undefined,
        ...pageDeps(side),
        place: { name: windowName, carry },
        walk: true,
        ...probesOf(platform),
      }),
  })
}

function useWindowPool(): WarmWindowPool {
  const poolRef = useRef<WarmWindowPool | null>(null)
  poolRef.current ??= new WarmWindowPool()
  useEffect(() => () => poolRef.current?.dispose(), [])
  return poolRef.current
}

const followsDaemonOthers = (
  located: ReturnType<typeof machineLocation<Listed>> | null,
  side: ThisSide,
): boolean =>
  located !== null &&
  located.machine.id === THIS &&
  side.web === undefined &&
  Boolean(side.machine?.other)

const builtHandles = (built: ReturnType<typeof machineWindow> | null) =>
  built === null
    ? { store: null, act: null, request: null }
    : { store: built.store, act: built.host.act, request: built.host.request }

function LiveComputerWindow(props: {
  readonly platform: Platform
  readonly side: ThisSide
  readonly named: Named
  readonly home: string
  readonly app: AppSettings | null
  readonly disposeApp?: (() => void) | undefined
}) {
  const { platform, side, named, home, app, disposeApp } = props
  useEffect(() => () => disposeApp?.(), [disposeApp])
  const pool = useWindowPool()
  const [tick, setTick] = useState(0)
  const reroute = useCallback(() => setTick((n) => n + 1), [])
  const windowName = windowOf(location.search)
  const carry = tick === 0 ? carriedOf(location.search) : null
  const { own, others, list } = listed(side, named, home)
  useSyncExternalStore(others?.subscribe ?? none, others?.now ?? nothing)
  const located = list.length > 0 ? machineLocation(list, inPlaceHere(reroute)) : null
  const built =
    located === null
      ? null
      : acquireComputer(pool, platform, side, {
          located,
          port: inPlaceRoutePort(reroute),
          windowName,
          carry,
        })
  const { store, act, request } = builtHandles(built)
  const follower = useSignedFollower(side.signed, store, act, platform)
  const refresh = useOthersFollower(followsDaemonOthers(located, side), store, request)
  useWindowSubscriptions(platform, side.machine, store)
  if (located === null || built === null) return null
  const email = side.signed?.view().email ?? ''
  const over = follower === null ? null : <OtherAccountAsk other={follower} page={email} />
  const { parts, mine } = buildComputerAppProps({
    platform,
    side,
    named,
    app,
    own,
    others,
    shown: located.machine,
    folder: located.folder,
    closed: located.closed,
    openProject: located.openProject,
    select: located.select,
    built,
    over,
    refresh,
  })
  return <ThisComputerApp parts={parts} own={mine} />
}

/** The window of this computer's machine, once its home is known. A machine whose home cannot be
 *  known (a browser's) starts with no project open, its projects listed. A browser that has not
 *  paired with this computer (`machine` null) shows a machine of its account alone. */
export async function thisComputerWindow(platform: Platform, side: ThisSide): Promise<ReactNode> {
  const { machine } = side
  const named = side.named ?? MAC
  const [found, settings] = await Promise.all([machine?.home() ?? null, shellSettings(platform)])
  return (
    <LiveComputerWindow
      platform={platform}
      side={side}
      named={named}
      home={found ?? ''}
      app={settings?.app ?? null}
      disposeApp={settings?.dispose}
    />
  )
}
