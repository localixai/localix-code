/**
 * The window of one computer of the phone app's list, as the Web shows a machine (the crumbs, the
 * workspace, the chat): built once for the computer the address names, reached through the relay
 * (`phone-reach.ts`), with what the phone adds: its touches, its notices, what other apps share and
 * the menu of its icon.
 */
import { feelTouch, followEvents, takeShared } from '@localix-code/ui'
import type { AppSettings, MachinesSlot, PageStore, NoticeTeller } from '@localix-code/ui'
import { useEffect, useSyncExternalStore } from 'react'

import { OPENS_AT } from '../src/host/account-place.ts'
import { enrollKeyOf } from '../src/host/enroll-key.ts'
import { machineBrowse } from '../src/host/machine-browse.ts'
import type { Listed } from '../src/host/machine-list.ts'
import { inPlaceHere, machineLocation } from '../src/host/machine-location.ts'
import { machineWindow } from '../src/host/machine-window.ts'
import type { Hub } from '../src/host/machines.ts'
import type { Platform } from '../src/host/platform/port.ts'
import { inPlaceRoutePort } from '../src/host/window-pool.ts'
import { MachineApp } from '../src/window/machine-app.tsx'
import type { IconMenu } from './phone-icon.ts'
import type { Reaches } from './phone-reach.ts'
import { reachOf } from './phone-reach.ts'
import { useWarmWindows } from './warm-windows.ts'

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
  const { computers } = reaches
  const list = useSyncExternalStore(computers.subscribe, computers.now)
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
      return machineWindow({
        at,
        route: { ...location.route, port },
        connect: reachOf(machine.id, reaches),
        far: machine.id,
        acts: reaches.account,
        missed: () => feelTouch('error'),
        hub,
      })
    },
  })
  const browse = machineBrowse({
    list,
    pool,
    hub,
    window: (other, where) =>
      machineWindow({
        at: where,
        connect: reachOf(other.id, reaches),
        far: other.id,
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
  readonly machine: Listed
  readonly location: ReturnType<typeof machineLocation<Listed>>
  readonly browse: ReturnType<typeof machineBrowse>
}

function Machine(props: PhoneWindow & { readonly parts: Parts; readonly list: readonly Listed[] }) {
  const { parts, list, cues, notices, shared, icon } = props
  const { machine, location, store, host } = parts
  useEffect(() => cues?.(store), [cues, store])
  useEffect(() => (notices ? followEvents(store, notices) : undefined), [notices, store])
  useEffect(() => shared?.((each) => takeShared(store, each)), [shared, store])
  useEffect(() => icon?.follow(store), [icon, store])
  const machines: MachinesSlot = {
    list,
    current: machine.id,
    pick: location.select,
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
      }}
    />
  )
}
