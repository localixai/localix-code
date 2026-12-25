/**
 * Devices, a view of the window's side beside Sessions, Files and Git (TERM-185): every simulator,
 * emulator and virtual machine of the computer, those that run first. A press opens its live screen
 * in a tab, started where it was stopped; its "…" stops, starts or deletes it, and + makes a new one.
 * It is the computer's list and not the project's, the same an agent's tool and every window see
 * (`device-list.ts`), followed only while it is shown.
 */
import type { Device, Devices, DeviceState, MadeSystem } from '@localix-code/contracts'
import { MADE_SYSTEMS } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useRef, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { Menu } from '../controls/menu.tsx'
import { SkeletonRows } from '../controls/skeleton.tsx'
import { MachineWait } from '../home/machine-wait.tsx'
import { WorkBand } from '../home/session-work.tsx'
import { Icon } from '../icons/icon.tsx'
import { matchesQuery } from '../lib/paths.ts'
import { useHold } from '../lib/use-hold.ts'
import { raise, useDevices } from './device-list.ts'
import type { Making } from './device-making.ts'
import { useMaking } from './device-making.ts'
import type { DeviceManage } from './device-manage.tsx'
import { DeviceMenu, DeviceQuick, useDeviceManage } from './device-manage.tsx'
import { aboutOf, glyphOf, inOrder, NEW } from './device-words.tsx'
import type { DevicesPort } from './devices-port.ts'

const SPINNER = <span className="lx-spinner" role="img" aria-label="Starting" />

const LEAD: { readonly [S in DeviceState]: (os: string) => ReactNode } = {
  running: (os) => glyphOf(os, 16),
  starting: () => SPINNER,
  stopped: (os) => glyphOf(os, 16),
}

interface Ways {
  /** Opens a device's tab, or with null the tab that offers them. */
  readonly open: (id: string | null) => void
  readonly beside: ((id: string) => void) | null
}

function Face(props: {
  readonly lead: ReactNode
  readonly name: string
  readonly about: string | null
}) {
  return (
    <>
      <span className="lx-row-lead">{props.lead}</span>
      <span className="lx-row-body">
        <span className="lx-row-main">
          <span className="lx-row-title">{props.name}</span>
        </span>
        {props.about === null ? null : (
          <span className="lx-row-meta">
            <span className="lx-row-folder">{props.about}</span>
          </span>
        )}
      </span>
    </>
  )
}

function DeviceRow(props: {
  readonly device: Device
  readonly on: boolean
  readonly press: () => void
  readonly manage: DeviceManage
  readonly beside: Ways['beside']
}) {
  const { device } = props
  const row = useRef<HTMLLIElement>(null)
  const hold = useHold(() => row.current?.querySelector<HTMLElement>('[data-row-menu]')?.click())
  return (
    <li
      ref={row}
      className="lx-session-row"
      data-managed=""
      data-on={props.on || undefined}
      data-state={device.state}
    >
      <button
        type="button"
        className="lx-session-button"
        onClick={(event) => (hold.held(event) ? undefined : props.press())}
        {...hold.pointer}
        onContextMenu={hold.onContextMenu}
      >
        <Face lead={LEAD[device.state](device.os)} name={device.name} about={aboutOf(device)} />
      </button>
      <DeviceQuick device={device} manage={props.manage} />
      <DeviceMenu device={device} manage={props.manage} beside={props.beside} />
    </li>
  )
}

/** One on its way, or not made: pressed, the tab that says why and tries again. */
function MakingRow({ making, open }: { readonly making: Making; readonly open: () => void }) {
  const { one, the } = NEW[making.os]
  const under = making.why === null
  return (
    <li className="lx-session-row">
      <button type="button" className="lx-session-button" onClick={open}>
        <Face
          lead={under ? SPINNER : <Icon name="warn" />}
          name={under ? `Making ${one}` : `${the} was not made`}
          about={null}
        />
      </button>
    </li>
  )
}

/** What stands in the list's place where there are none to list, by the reason; its button opens
 *  the tab that has what to do about it. */
const NONE: {
  readonly [K in Exclude<Devices['kind'], 'here'>]: {
    readonly say: string
    readonly act: string | null
  }
} = {
  missing: { say: 'Devices need a small program, twin.', act: 'Set Up' },
  old: { say: 'Devices need a newer twin.', act: 'Set Up' },
  coming: { say: 'twin is on its way.', act: 'Show' },
  unavailable: { say: 'Devices need a Mac with Apple silicon.', act: null },
  older: { say: 'The service needs a restart to show devices.', act: 'Show' },
  failed: { say: 'The devices could not be read.', act: 'Show' },
}

function Nothing(props: { readonly say: string; readonly act: string | null; run: () => void }) {
  return (
    <div className="lx-quiet lx-list-note lx-work-empty">
      <p>{props.say}</p>
      {props.act === null ? null : <Button onClick={props.run}>{props.act}</Button>}
    </div>
  )
}

function NewDevice({ make }: { readonly make: (os: MadeSystem) => void }) {
  return (
    <Menu
      label="New Device"
      align="end"
      fixed
      entries={MADE_SYSTEMS.map((os) => ({
        id: os,
        label: NEW[os].name,
        detail: NEW[os].about,
        lead: glyphOf(os, 16),
      }))}
      pick={(entry) => make(entry.id as MadeSystem)}
      trigger={(trigger) => (
        <button
          type="button"
          className="lx-icon-button"
          aria-label="New Device"
          title="New Device"
          {...trigger}
        >
          <Icon name="plus" />
        </button>
      )}
    />
  )
}

function Listed(props: {
  readonly port: DevicesPort
  readonly devices: readonly Device[]
  readonly front: string | null
  readonly ways: Ways
}) {
  const { port, ways } = props
  const [query, setQuery] = useState('')
  const { manage, question } = useDeviceManage(port)
  const { making, make } = useMaking(port, ways.open)
  const shown = inOrder(props.devices).filter((device) =>
    matchesQuery(query, device.name, aboutOf(device)),
  )
  const press = (device: Device) => {
    ways.open(device.id)
    raise(port, device)
  }
  return (
    <>
      {question}
      <WorkBand {...{ query, setQuery }} label="Search devices" add={<NewDevice make={make} />} />
      <ul className="lx-session-rows">
        {making === null ? null : <MakingRow making={making} open={() => ways.open(null)} />}
        {shown.map((device) => (
          <DeviceRow
            key={device.id}
            device={device}
            on={device.id === props.front}
            press={() => press(device)}
            manage={manage}
            beside={ways.beside}
          />
        ))}
      </ul>
      {shown.length > 0 || making !== null ? null : (
        <p className="lx-quiet lx-list-note lx-work-empty">
          {query === '' ? 'No Devices' : 'No Matching Devices'}
        </p>
      )}
    </>
  )
}

export function DevicesPanel(props: {
  readonly port: DevicesPort
  /** The device whose tab is in front. */
  readonly front: string | null
  readonly ways: Ways
}) {
  const { port, front, ways } = props
  const devices = useDevices(port)
  return (
    <section className="lx-sessions" data-look="work" aria-label="Devices">
      {devices === null ? (
        <MachineWait>
          <SkeletonRows count={4} />
        </MachineWait>
      ) : 'devices' in devices ? (
        <Listed {...{ port, front, ways }} devices={devices.devices} />
      ) : (
        <Nothing {...NONE[devices.kind]} run={() => ways.open(null)} />
      )}
    </section>
  )
}
