/**
 * The window of one machine of the phone app's list (`src/host/phone/machines.ts`), as the Web
 * shows a machine (the crumbs, the workspace, the chat): built once for the machine the address
 * names, reached by its kind (`phone-reach.ts`). The machine's menu lists every machine of the
 * kinds as one and adds one; a server of this phone adds its own (its sheet, the cover where a
 * new chat would be while it stands stopped, the agents it may still take, and Install where its
 * localixd is older than the page needs: `too-old.ts`).
 */
import {
  feelTouch,
  followEvents,
  PhoneAgentsOffer,
  statusOf,
  StoppedCover,
  takeShared,
  usePageSelector,
} from '@localix-code/ui'
import type { AppSettings, MachinesSlot, PageStore, NoticeTeller } from '@localix-code/ui'
import { useEffect, useSyncExternalStore } from 'react'

import { inPlaceHere, machineLocation } from '../src/host/machine-location.ts'
import { machineWindow } from '../src/host/machine-window.ts'
import type { Hub } from '../src/host/machines.ts'
import { inPlaceRoutePort } from '../src/host/window-pool.ts'
import type { ListedMachine } from '../src/host/phone/machines.ts'
import { listMachines } from '../src/host/phone/machines.ts'
import { AGENT_MARKS } from '../src/host/phone/marks.ts'
import { machineBrowse } from '../src/host/machine-browse.ts'
import { NO_NEWER, tooOldWay, updateLocalixd } from '../src/host/phone/too-old.ts'
import { OPENS_AT } from '../src/host/account-place.ts'
import type { Platform } from '../src/host/platform/port.ts'
import { MachineApp } from '../src/window/machine-app.tsx'
import type { IconMenu } from './phone-icon.ts'
import type { Reaches } from './phone-reach.ts'
import { reachOf } from './phone-reach.ts'
import type { Sheets } from './phone-sheets.tsx'
import { ownParts, useSheets } from './phone-sheets.tsx'
import { useWarmWindows } from './warm-windows.ts'

const none = () => () => undefined
const nothing = () => null

/** The one list as it is now: this phone's servers with their state, then the account's. */
export function machinesNow(reaches: Reaches): ListedMachine[] {
  const { servers } = reaches.servers.snapshot()
  return listMachines({
    phone: servers.map((each) => ({ id: each.id, name: each.name, status: statusOf(each) })),
    account: reaches.computers?.now() ?? [],
  })
}

/** The list, kept in step with this phone's servers and the account's computers. */
function useMachines(reaches: Reaches): ListedMachine[] {
  useSyncExternalStore(reaches.servers.subscribe, reaches.servers.snapshot)
  useSyncExternalStore(reaches.account?.subscribe ?? none, reaches.account?.opened ?? nothing)
  useSyncExternalStore(reaches.computers?.subscribe ?? none, reaches.computers?.now ?? nothing)
  return machinesNow(reaches)
}

interface PhoneWindow {
  readonly reaches: Reaches
  readonly hub: Hub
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

export function LivePhoneMachine(props: PhoneWindow) {
  const { reaches, hub } = props
  const list = useMachines(reaches)
  const { pool, reroute } = useWarmWindows()
  if (list.length === 0) return null
  const location = machineLocation(list, inPlaceHere(reroute))
  const { machine, at } = location
  const port = inPlaceRoutePort(reroute)
  const built = pool.acquire({
    at,
    route: location.route,
    port,
    windowName: null,
    hub,
    create: () => {
      const retry = () => made.host.act({ type: 'daemon', action: 'retry' })
      const install = () =>
        void updateLocalixd(reaches.servers, machine.own, retry).catch(() => undefined)
      const made = machineWindow({
        at,
        route: { ...location.route, port },
        connect: reachOf(machine, reaches),
        ...(machine.kind === 'account' ? { far: machine.own } : {}),
        ...(machine.kind === 'phone' ? { actions: { install } } : {}),
        acts: reaches.account,
        missed: () => feelTouch('error'),
        hub,
      })
      return made
    },
  })
  const browse = machineBrowse({
    list,
    pool,
    hub,
    window: (other, where) =>
      machineWindow({
        at: where,
        connect: reachOf(other, reaches),
        ...(other.kind === 'account' ? { far: other.own } : {}),
        acts: reaches.account,
        hub,
        quiet: true,
      }),
    openOn: location.openOn,
  })
  const parts = { ...built, machine, location, browse }
  return <Machine {...props} parts={parts} list={list} />
}

type Parts = ReturnType<typeof machineWindow> & {
  readonly machine: ListedMachine
  readonly location: ReturnType<typeof machineLocation<ListedMachine>>
  readonly browse: ReturnType<typeof machineBrowse>
}

/** The machines screen of the phone: its own servers first, the account's after; another one
 *  opens in this window (`location.select`, reached by its kind through `reachOf`). */
function machinesOf(
  list: readonly ListedMachine[],
  parts: Parts,
  sheets: Pick<Sheets, 'add' | 'adding'>,
  own: (id: string) => ReturnType<typeof ownParts>,
): MachinesSlot {
  return {
    list,
    current: parts.machine.id,
    pick: parts.location.select,
    add: () => sheets.add(),
    adding: sheets.adding,
    own: (id) => {
      const found = list.find((each) => each.id === id)
      return found?.kind === 'phone' ? own(found.own) : null
    },
    self: 'This phone',
    opensAt: OPENS_AT,
  }
}

function Machine(
  props: PhoneWindow & { readonly parts: Parts; readonly list: readonly ListedMachine[] },
) {
  const { reaches, parts, list, cues, notices, shared, icon } = props
  const { servers } = reaches.servers.snapshot()
  // The connection alone: the phone's whole window under this is not drawn again by a word
  // streamed into a chat (TERM-152).
  const connection = usePageSelector(parts.store, (snap) => snap.view.connection)
  const { machine, location, store, host } = parts
  useEffect(() => cues?.(store), [cues, store])
  useEffect(() => (notices ? followEvents(store, notices) : undefined), [notices, store])
  useEffect(() => shared?.((each) => takeShared(store, each)), [shared, store])
  useEffect(() => icon?.follow(store), [icon, store])
  const server =
    machine.kind === 'phone' ? servers.find((each) => each.id === machine.own) : undefined
  const sheets = useSheets(reaches, server !== undefined && !server.installed ? server.id : null)
  const stopped = server?.phase === 'stopped' || server?.phase === 'failed'
  // A too-old localixd the app has no newer one for: the problem says so, and offers no Install.
  const failed = connection.phase === 'failed' ? connection.problem : null
  const way = tooOldWay(server, failed)
  useEffect(() => {
    if (way === 'none-newer') host.hostEvent({ kind: 'newest', said: NO_NEWER })
  }, [way, host])
  const manage = machine.kind === 'phone' ? () => sheets.manage(machine.own) : null
  const cover = (
    <StoppedCover
      servers={reaches.servers}
      id={machine.own}
      connection={connection.phase}
      reconnect={() => host.act({ type: 'daemon', action: 'retry' })}
    />
  )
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
        add: () => Promise.resolve(sheets.add()),
        addAlways: true,
        closed: location.at.closed,
        closeProject: () => location.openProject(''),
        request: host.request,
        openProject: location.openProject,
        ...(manage === null ? {} : { manageServer: manage }),
        // Stopped, the window stays whole (its drawer, Settings, the other machines): the cover
        // stands where a new chat would, as a machine that does not answer shows.
        ...(stopped ? { noDaemon: cover } : {}),
        over: sheets.sheets,
        app: props.app,
        machines: machinesOf(list, parts, sheets, (id) => ownParts(reaches, id, sheets.keys)),
        agentWindow: true,
        browse: parts.browse,
        pages: parts.pages,
        ...(machine.kind === 'phone'
          ? {
              agentsOffer: (
                <PhoneAgentsOffer servers={reaches.servers} id={machine.own} marks={AGENT_MARKS} />
              ),
            }
          : {}),
      }}
    />
  )
}
