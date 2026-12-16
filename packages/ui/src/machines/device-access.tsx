/**
 * A machine's devices and what each may do on it: every device of the account and every one
 * paired here on a row (its name, which one it is and when it last came, its role in words), and
 * one step away its page (`DevicePage`). The machine's own device, the person at it, only says
 * what it is. The list is the machine's word (`AccessDevice`); every act is told to the caller
 * (`DeviceAct`), which sends it to the machine.
 */
import { SettingsItemRow } from '@localix-code/ui-kit'
import { useState } from 'react'

import { FactRow, Group, Row } from '../home/daemon-rows.tsx'
import { DevicePage } from './device-page.tsx'
import type { AccessDevice, DeviceAct } from './device-roles.ts'
import { agoOf, roleSaid } from './device-roles.ts'

/** A device's second line: which one it is here, and when it last came. */
function rowSaid(device: AccessDevice, self: string, now: number): string | undefined {
  const seen = agoOf(device.seen, now)
  const parts = [device.here ? self : null, seen === null ? null : `seen ${seen}`]
  const said = parts.filter((part) => part !== null).join(' · ')
  return said === '' ? undefined : said
}

/** A row's second line as its prop, absent where there is nothing to say. */
const detailOf = (said: string | undefined) => (said === undefined ? {} : { detail: said })

export function DeviceAccess(props: {
  /** The machine, by its name. */
  readonly machine: string
  /** What this device is called here: `This browser`, `This phone`. */
  readonly self: string
  /** Whether the machine's list was read; until then nothing is said of the devices. */
  readonly read: boolean
  readonly devices: readonly AccessDevice[]
  readonly now: number
  readonly act: (act: DeviceAct) => void
  /** The device whose page is open at first (an ask's row leads to it); none: the list. */
  readonly at?: string
}) {
  const [open, show] = useState<string | null>(props.at ?? null)
  const shown = props.devices.find((device) => device.id === open && !device.local)
  if (shown)
    return (
      <DevicePage
        device={shown}
        machine={props.machine}
        now={props.now}
        act={props.act}
        back={() => show(null)}
      />
    )
  return (
    <Group note="What may reach this machine, and what each may do here.">
      {props.read ? null : <SettingsItemRow title="Reading the devices…" muted />}
      {props.devices.map((device) =>
        device.local ? (
          <FactRow
            key={device.id}
            name={device.name}
            detail="The person at this machine"
            value="Everything"
          />
        ) : (
          <Row
            key={device.id}
            name={device.name}
            {...detailOf(rowSaid(device, props.self, props.now))}
            value={roleSaid(device.role)}
            open={() => show(device.id)}
          />
        ),
      )}
    </Group>
  )
}
