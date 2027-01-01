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
import type { AppSettings } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useEffect, useSyncExternalStore } from 'react'

import { inPlaceHere, machineLocation } from '../src/host/machine-location.ts'
import { enrollKeyOf } from '../src/host/enroll-key.ts'
import { machineWindow } from '../src/host/machine-window.ts'
import type { WarmWindowPool } from '../src/host/window-pool.ts'
import { inPlaceRoutePort } from '../src/host/window-pool.ts'
import { browseOf } from '../src/host/platform/index.ts'
import type { Platform } from '../src/host/platform/port.ts'
import type { Listed } from '../src/host/machine-list.ts'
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
import type { Named, ThisSide, WebSide } from './this-computer-side.ts'
import { browseFor, hubOf, pageDeps, probesOf, wayOf } from './this-computer-side.ts'
import { useWarmWindows } from './warm-windows.ts'

export type { ThisSide, WebSide }

/** What the app adds to Settings where the shell takes its updates; none where it takes none. */
function shellSettings(platform: Platform): Promise<OwnedAppSettings | null> {
  const { updates } = platform
  if (updates === null) return Promise.resolve(null)
  return appSettings({ shell: updates, browse: browseOf(platform), haptics: false })
}

const MAC: Named = { name: 'This Mac', detail: 'localixd on this Mac', self: 'This Mac' }

/** This computer first where it is here, then the account's other machines: a browser's as its
 *  account lists them, the Mac's as its localixd does. */
function listed(side: ThisSide, named: Named, home: string) {
  const { machine, web } = side
  const own: Listed | null =
    machine === null
      ? null
      : { id: THIS, name: named.name, root: home, detail: named.detail, way: 'this' }
  const others = web?.others ?? (machine?.other ? daemonOthers : null)
  return { others, list: [...(own ? [own] : []), ...(others?.now() ?? [])] }
}

/** What the platform adds to the window where it has it; its disk only on this computer. */
function platformParts(platform: Platform, here: boolean, app: AppSettings | null) {
  const { keeper, onDisk, newWindow } = platform
  return {
    ...(keeper === null ? {} : { keeper }),
    ...(keeper === null || !here ? {} : { keepsThis: true as const }),
    ...(onDisk === null || !here ? {} : { onDisk }),
    ...(app === null ? {} : { app }),
    ...(newWindow === null ? {} : { newWindow }),
  }
}

const webActs = (web: WebSide | undefined) => (web ? { join: web.join, remove: web.remove } : {})

function buildComputerAppProps(args: {
  readonly platform: Platform
  readonly side: ThisSide
  readonly named: Named
  readonly app: AppSettings | null
  readonly list: readonly Listed[]
  readonly located: ReturnType<typeof machineLocation<Listed>>
  readonly built: ReturnType<typeof machineWindow>
  readonly over: ReactNode | null
  readonly refresh: (() => Promise<void>) | undefined
  readonly browse: ReturnType<typeof browseFor>
}) {
  const { platform, side, named, app, list, located, built, over, refresh } = args
  const { machine, at, select, openProject } = located
  const { store, host, readers, docs, layout, asks, walk } = built
  const parts = {
    store,
    readers,
    docs,
    layout,
    asks,
    walk,
    agentWindow: true as const,
    folder: at.folder,
    machine,
    list,
    select,
    closed: at.closed,
    enrollKey: enrollKeyOf(host.request),
    closeProject: () => openProject(''),
    request: host.request,
    devices: built.devices,
    openProject,
    browse: args.browse,
    ...platformParts(platform, machine.id === THIS, app),
    ...(over === null ? {} : { over }),
  }
  const mine: Own = {
    current: machine.id,
    select,
    self: named.self,
    refresh,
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
  const hub = hubOf(side)
  return pool.acquire({
    at: located.at,
    route: located.route,
    port,
    windowName,
    hub,
    create: () =>
      machineWindow({
        at: located.at,
        route: { ...located.route, port },
        ...wayOf(side.machine, located.machine.id, side.web ?? null),
        ...pageDeps(side),
        place: { name: windowName, carry },
        walk: true,
        ...probesOf(platform, located.machine.id),
      }),
  })
}

/** Whether the window is on this computer's own localixd. */
const isHere = (located: ReturnType<typeof machineLocation<Listed>> | null): boolean =>
  located?.machine.id === THIS

const followsDaemonOthers = (
  located: ReturnType<typeof machineLocation<Listed>> | null,
  side: ThisSide,
): boolean => isHere(located) && side.web === undefined && Boolean(side.machine?.other)

/** The app's account as the window's machine follows it: this Mac's own localixd alone. Another
 *  machine's word of its account starts nothing here; it is signed in from its Settings. */
const followedBy = (
  located: ReturnType<typeof machineLocation<Listed>> | null,
  side: ThisSide,
): ThisSide['signed'] => (isHere(located) ? side.signed : undefined)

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
  const { pool, tick, reroute } = useWarmWindows()
  const windowName = windowOf(location.search)
  const carry = tick === 0 ? carriedOf(location.search) : null
  const { others, list } = listed(side, named, home)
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
  const follower = useSignedFollower(followedBy(located, side), store, act, platform)
  const refresh = useOthersFollower(followsDaemonOthers(located, side), store, request)
  useWindowSubscriptions(platform, side.machine, store, { here: isHere(located), located })
  if (located === null || built === null) return null
  const email = side.signed?.view().email ?? ''
  const over = follower === null ? null : <OtherAccountAsk other={follower} page={email} />
  const { parts, mine } = buildComputerAppProps({
    platform,
    side,
    named,
    app,
    list,
    located,
    built,
    over,
    refresh: refresh ?? others?.refresh,
    browse: browseFor(pool, side, list, located.openOn),
  })
  return <ThisComputerApp parts={parts} own={mine} />
}

/** The window of this computer's machine, once its home is known. A machine whose home cannot be
 *  known (a browser's) starts with no project open, its projects listed. A browser has no machine
 *  of its own (`machine` null): it shows its account's alone. */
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
