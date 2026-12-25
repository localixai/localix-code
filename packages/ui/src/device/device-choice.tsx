/**
 * Open a Device, a device's tab before it is one's (TERM-183), on the screen every choice of a start
 * stands on: the computer's devices, those that run first, each opened with one press, and under
 * them the devices that can be made here. A search stands over them once there are more than a few.
 * While one is made the page says so, and why it was not, in the words of the program that makes
 * them.
 */
import type { Device, Devices, MadeSystem } from '@localix-code/contracts'
import { MADE_SYSTEMS } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { SearchField } from '../controls/fields.tsx'
import { SkeletonRows } from '../controls/skeleton.tsx'
import { StartRow } from '../first-run/start-row.tsx'
import { MachineWait } from '../home/machine-wait.tsx'
import { matchesQuery } from '../lib/paths.ts'
import { aboutOf, glyphOf, inOrder, NEW } from './device-words.tsx'
import type { Making } from './device-making.ts'
import { useMaking } from './device-making.ts'
import { DevicePage } from './device-page.tsx'
import { DeviceSaid, DeviceWaits } from './device-said.tsx'
import type { DevicesPort } from './devices-port.ts'

/** From how many devices the list offers its search. */
const SEARCH_FROM = 9

function Rows(props: { readonly label: string; readonly children: readonly ReactNode[] }) {
  return props.children.length === 0 ? null : (
    <div className="lx-begin-agents" role="group" aria-label={props.label}>
      {props.children}
    </div>
  )
}

function Listed(props: {
  readonly devices: readonly Device[]
  readonly choose: (id: string) => void
  readonly make: (os: MadeSystem) => void
}) {
  const [query, setQuery] = useState('')
  const devices = inOrder(props.devices).filter((device) =>
    matchesQuery(query, device.name, aboutOf(device)),
  )
  const systems = MADE_SYSTEMS.filter((os) => matchesQuery(query, NEW[os].name))
  return (
    <DevicePage>
      {props.devices.length >= SEARCH_FROM ? (
        <SearchField query={query} set={setQuery} label="Search devices" />
      ) : null}
      <Rows label="Devices">
        {devices.map((device) => (
          <StartRow
            key={device.id}
            mark={glyphOf(device.os, 24)}
            name={device.name}
            about={aboutOf(device)}
            onClick={() => props.choose(device.id)}
          />
        ))}
      </Rows>
      <Rows label="New device">
        {systems.map((os) => (
          <StartRow
            key={os}
            mark={glyphOf(os, 24)}
            name={NEW[os].name}
            about={NEW[os].about}
            onClick={() => props.make(os)}
          />
        ))}
      </Rows>
      {devices.length + systems.length === 0 ? (
        <p className="lx-begin-lead">No device matches.</p>
      ) : null}
    </DevicePage>
  )
}

/** One on its way, or why it was not made. */
function MakingOne(props: {
  readonly making: Making
  readonly make: (os: MadeSystem) => void
  readonly leave: () => void
}) {
  const { os, why } = props.making
  const { one, the, takes } = NEW[os]
  if (why === null)
    return (
      <DeviceWaits
        title={`Making ${one}`}
        share={null}
        {...(takes === undefined ? {} : { detail: takes })}
      />
    )
  return (
    <DeviceSaid title={`${the} was not made`} detail={why}>
      <Button look="ink" onClick={() => props.make(os)}>
        Try Again
      </Button>
      <Button onClick={props.leave}>All Devices</Button>
    </DeviceSaid>
  )
}

export function DeviceChoice(props: {
  readonly port: DevicesPort
  /** The computer's devices; null until it first answered. */
  readonly devices: Extract<Devices, { kind: 'here' }> | null
  readonly choose: (id: string) => void
}) {
  const { devices, choose } = props
  const { making, make, leave } = useMaking(props.port, choose)
  if (devices === null)
    return (
      <DevicePage>
        <MachineWait>
          <SkeletonRows count={4} />
        </MachineWait>
      </DevicePage>
    )
  if (making !== null) return <MakingOne {...{ making, make, leave }} />
  return <Listed devices={devices.devices} {...{ choose, make }} />
}
