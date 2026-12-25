/**
 * The window of one computer of the phone app's list, as the Web shows a machine (the crumbs, the
 * workspace, the chat): built once for the computer the address names, a server of this phone or a
 * computer of the account (`phone-reach.ts`), with what the phone adds: its touches, its notices, what
 * other apps share and the menu of its icon. A server that does not run has its own screen in the
 * window's place (`phone-servers.tsx`); one the app opens on is started.
 */
import type { Phase } from '@localix-code/contracts'
import { feelTouch, followEvents, takeShared } from '@localix-code/ui'
import type { AppSettings, MachinesSlot, PageStore, NoticeTeller } from '@localix-code/ui'
import { useEffect, useRef, useSyncExternalStore } from 'react'

import { OPENS_AT } from '../src/host/account-place.ts'
import { enrollKeyOf } from '../src/host/enroll-key.ts'
import { machineBrowse } from '../src/host/machine-browse.ts'
import type { Listed } from '../src/host/machine-list.ts'
import { inPlaceHere, machineLocation } from '../src/host/machine-location.ts'
import { machineWindow } from '../src/host/machine-window.ts'
import type { Hub } from '../src/host/machines.ts'
import type { Platform } from '../src/host/platform/port.ts'
import { phoneList, stands } from '../src/host/phone/machines.ts'
import { inPlaceRoutePort } from '../src/host/window-pool.ts'
import { MachineApp } from '../src/window/machine-app.tsx'
import type { IconMenu } from './phone-icon.ts'
import type { Reaches } from './phone-reach.ts'
import { isServer, reachOf } from './phone-reach.ts'
import type { ServerMoves } from './phone-servers.tsx'
import { serverActs, StoppedServer } from './phone-servers.tsx'
import type { useWarmWindows } from './warm-windows.ts'

/** The page's warm windows, one pool for the start and the window. */
export type Windows = ReturnType<typeof useWarmWindows>

interface PhoneWindow {
  readonly reaches: Reaches
  readonly hub: Hub
  readonly windows: Windows
  /** What a person does to a server that leads out of the window. */
  readonly moves: ServerMoves
  /** What the app adds to Settings of its own: its updates, the hand's touches, About. */
  readonly app: AppSettings
  /** Watches the active store for reply/done/ask haptic cues. */
  readonly cues?: ((store: PageStore) => () => void) | undefined
  /** Delivers waiting notices to the native Android shell when the app is away. */
  readonly notices?: NoticeTeller | null | undefined
  /** Hears what other apps share into this one. */
  readonly shared?: Platform['shared'] | undefined
  /** The app's icon: its menu names the last chats, and opens the app by its links. */
  readonly icon?: IconMenu | undefined
}

const none = () => () => undefined
const EMPTY: readonly Listed[] = []

/** This phone's servers and the list they make with the account's computers, as each changes. */
function useComputers({ servers, computers }: Reaches) {
  const own = useSyncExternalStore(servers.subscribe, servers.snapshot)
  const far = useSyncExternalStore(computers?.subscribe ?? none, computers?.now ?? (() => EMPTY))
  return { own, far, list: phoneList(own, far) }
}

/** What reaching the computer `id` gives its window: a server's remote access is this app's to turn,
 *  and its account its own once the app is signed in; a computer of the account is reached from afar. */
function depsOf(id: string, reaches: Reaches) {
  const { servers, account } = reaches
  const way = reachOf(id, reaches)
  if (!isServer(reaches, id)) return { ...way, far: id, acts: account }
  return {
    ...way,
    acts: account.opened() === null ? account : null,
    remote: (on: boolean) => servers.remote(id, on),
  }
}

/** Starts the server the app opens on: opening the app is asking for it. One stopped later, by the
 *  person or by itself, waits for its Start. */
function useOpenedOn({ servers }: Reaches, id: string | null): void {
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    const server = servers.snapshot().find((each) => each.id === id)
    // What went wrong is in the server's own state, on its screen.
    if (server?.phase === 'stopped') void servers.start(server.id).catch(() => undefined)
  }, [servers, id])
}

/** The window on the computer `location` names, built the first time it is asked for. */
export function windowOn(on: {
  readonly location: ReturnType<typeof machineLocation<Listed>>
  readonly reaches: Reaches
  readonly hub: Hub
  readonly windows: Windows
}): ReturnType<typeof machineWindow> {
  const { reaches, hub } = on
  const { machine, at, route } = on.location
  const port = inPlaceRoutePort(on.windows.reroute)
  return on.windows.pool.acquire({
    at,
    route,
    port,
    windowName: null,
    hub,
    create: () =>
      machineWindow({
        at,
        route: { ...route, port },
        ...depsOf(machine.id, reaches),
        missed: () => feelTouch('error'),
        hub,
      }),
  })
}

export function LivePhoneMachine(props: PhoneWindow) {
  const { reaches, hub } = props
  const { servers } = reaches
  const { own, far, list } = useComputers(reaches)
  const { pool, reroute } = props.windows
  const location = list.length === 0 ? null : machineLocation(list, inPlaceHere(reroute))
  useOpenedOn(reaches, location?.machine.id ?? null)
  if (location === null) return null
  const { machine } = location
  const server = own.find((each) => each.id === machine.id)
  /** Turns to the computer `id`; a server that does not run is started by being chosen. */
  const pick = (id: string): void => {
    const chosen = own.find((each) => each.id === id)
    if (chosen !== undefined && !stands(chosen)) void servers.start(id).catch(() => undefined)
    location.select(id)
  }
  if (server !== undefined && !stands(server)) {
    const [first] = far
    return (
      <StoppedServer
        key={server.id}
        servers={servers}
        server={server}
        others={own.filter((each) => each.installed && each.id !== server.id)}
        pick={pick}
        moves={props.moves}
        computer={first ? { name: first.name, go: () => location.select(first.id) } : null}
      />
    )
  }
  const built = windowOn({ location, reaches, hub, windows: props.windows })
  const peek = machineBrowse({
    list,
    pool,
    hub,
    window: (other, where) =>
      machineWindow({ at: where, ...depsOf(other.id, reaches), hub, quiet: true }),
    openOn: location.openOn,
  })
  // A server that does not run has no projects to read: the sheet offers to start it.
  const resting = new Set(own.filter((each) => each.phase !== 'running').map((each) => each.id))
  const browse = (id: string) => (resting.has(id) ? null : peek(id))
  const parts = { ...built, machine, location: { ...location, select: pick }, browse }
  return <Machine {...props} parts={parts} list={list} />
}

type Parts = ReturnType<typeof machineWindow> & {
  readonly machine: Listed
  readonly location: ReturnType<typeof machineLocation<Listed>>
  readonly browse: ReturnType<typeof machineBrowse>
}

/** Whether a connection in each phase is over, or waits between its attempts, with none under way. */
const RESTS: { readonly [P in Phase]: boolean } = {
  starting: false,
  ready: false,
  missing: true,
  failed: true,
  stopped: true,
}

/** Reaches the computer at once as its window comes back: a server of this phone stopped and started
 *  again answers now, and the connection its window kept would wait out its last pause first. */
function useReachedAnew({ store, host }: Pick<Parts, 'store' | 'host'>): void {
  useEffect(() => {
    if (RESTS[store.snapshot().view.connection.phase]) host.act({ type: 'daemon', action: 'retry' })
  }, [store, host])
}

function Machine(props: PhoneWindow & { readonly parts: Parts; readonly list: readonly Listed[] }) {
  const { parts, list, cues, notices, shared, icon, reaches, moves } = props
  const { machine, location, store, host } = parts
  useReachedAnew(parts)
  useEffect(() => cues?.(store), [cues, store])
  useEffect(() => {
    if (!notices) return undefined
    const holds = (why: 'work' | 'answer', on: boolean) =>
      host.hostEvent({ kind: 'holds', why, on })
    return followEvents(store, notices, { holds })
  }, [notices, store, host])
  useEffect(() => shared?.((each) => takeShared(store, each)), [shared, store])
  useEffect(() => icon?.follow(store), [icon, store])
  const machines: MachinesSlot = {
    list,
    current: machine.id,
    pick: location.select,
    own: (id) => serverActs(reaches.servers, id, moves),
    self: 'This phone',
    opensAt: OPENS_AT,
  }
  return (
    <MachineApp
      parts={{
        store,
        readers: parts.readers,
        docs: parts.docs,
        layout: parts.layout,
        asks: parts.asks,
        folder: location.at.folder,
        machine,
        list,
        select: location.select,
        enrollKey: enrollKeyOf(host.request),
        closed: location.at.closed,
        closeProject: () => location.openProject(''),
        request: host.request,
        openProject: location.openProject,
        app: props.app,
        machines,
        agentWindow: true,
        browse: parts.browse,
        pages: parts.pages,
        devices: parts.devices,
        // A server of the phone's own has New Server among its rows; without one, it is offered here.
        ...(reaches.servers.snapshot().length === 0 ? { addHere: moves.another } : {}),
      }}
    />
  )
}
