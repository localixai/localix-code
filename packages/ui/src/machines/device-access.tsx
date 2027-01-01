/**
 * A machine's devices and what each may do on it: every device of the account and every one
 * paired here on a row (its name, which one it is and when it last came, its role in words), and
 * one step away its page (`DevicePage`). The machine's own device, the person at it, only says
 * what it is. The list is the machine's word (`DeviceRow`); every act is told to the caller
 * (`DeviceAct`), which sends it to the machine. Two devices of one name are told apart by the
 * start of their ids.
 */
import type { DeviceRow } from '@localix-code/contracts'
import { SettingsItemRow } from '@localix-code/ui-kit'
import { useState } from 'react'

import { SkeletonBar } from '../controls/skeleton.tsx'
import { FactRow, Group, Row } from '../controls/setting-rows.tsx'
import { DevicePage } from './device-page.tsx'
import type { DeviceAct } from './device-roles.ts'
import { agoOf, isOwn, roleSaid } from './device-roles.ts'
import { MachineWait } from '../home/machine-wait.tsx'

/** A device's second line: which one it is here (this device, or the start of its id where
 *  another shares its name), and when it last came. */
function rowSaid(
  device: DeviceRow,
  all: readonly DeviceRow[],
  self: string,
  now: number,
): string | undefined {
  const twin = all.some((other) => other !== device && other.name === device.name)
  const which = device.here ? self : twin ? device.id.slice(0, 8) : null
  const seen = agoOf(device.lastSeen, now)
  const said = [which, seen === null ? null : `seen ${seen}`]
    .filter((part) => part !== null)
    .join(' · ')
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
  readonly devices: readonly DeviceRow[]
  readonly now: number
  readonly act: (act: DeviceAct) => void
  /** The device whose page is open at first (an ask's row leads to it); none: the list. */
  readonly at?: string
}) {
  const [open, show] = useState<string | null>(props.at ?? null)
  const shown = props.devices.find((device) => device.id === open && !isOwn(device))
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
    <Group note="What may reach this computer, and what each may do here.">
      {/* Until the list is read, its rows' places wait as skeletons: no sentence, no empty list. */}
      {props.read ? null : (
        <MachineWait say="title">
          {[0, 1].map((index) => (
            <SettingsItemRow
              key={index}
              title={<SkeletonBar width={index === 0 ? '40%' : '28%'} height={11} />}
              detail={<SkeletonBar width="56%" height={8} />}
            />
          ))}
        </MachineWait>
      )}
      {props.devices.map((device) =>
        isOwn(device) ? (
          <FactRow
            key={device.id}
            name={device.name}
            detail="The person at this computer"
            value="Everything"
          />
        ) : (
          <Row
            key={device.id}
            name={device.name}
            {...detailOf(rowSaid(device, props.devices, props.self, props.now))}
            value={roleSaid(device.profile)}
            open={() => show(device.id)}
          />
        ),
      )}
    </Group>
  )
}
