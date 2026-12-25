/**
 * What stands in a device's tab when there is no screen to draw (TERM-183): one sentence, what it
 * needs under it and the one thing to do, in the middle of the place, as a web page that did not
 * come has it (`web/page-failed.tsx`). The program the devices need is offered and awaited on the
 * page the devices then stand on (`device-page.tsx`).
 */
import type { Devices } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useRef, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { sizeOf } from '../home/machine-section.tsx'
import { DevicePage } from './device-page.tsx'

export function DeviceSaid(props: {
  readonly title: string
  readonly detail?: string | null
  readonly children?: ReactNode
}) {
  return (
    <div className="lx-web-failed">
      <p className="lx-connection-title" role="status">
        {props.title}
      </p>
      {props.detail ? <p className="lx-connection-detail">{props.detail}</p> : null}
      {props.children ? <div className="lx-connection-actions">{props.children}</div> : null}
    </div>
  )
}

/** Something asked of the computer, and why it did not come about the last time. */
export interface Attempt {
  readonly run: () => void
  readonly why: string | null
}

/** `act` as an attempt. It is held by the tab and not by the panel that offers it: the panel goes
 *  while the thing is under way, and the reason comes after. */
export function useAttempt(act: () => Promise<string | null>): Attempt {
  const [why, setWhy] = useState<string | null>(null)
  const under = useRef(false)
  return {
    why,
    run: () => {
      // One already under way is the one asked for.
      if (under.current) return
      under.current = true
      setWhy(null)
      void act().then((said) => {
        under.current = false
        setWhy(said)
      })
    },
  }
}

interface Acts {
  readonly again: () => void
  readonly install: Attempt
  /** What stands where the localixd is from before devices: the window's to say
   *  (`older-service.tsx`). */
  readonly older: ReactNode
}

/** The program is to be downloaded: what it is for, how much, and Download; why not, when it did
 *  not come. */
function ToDownload(props: {
  readonly need: string
  readonly size: number | null
  readonly install: Attempt
}) {
  const { why, run } = props.install
  const much = props.size === null ? '' : `, ${sizeOf(props.size)}`
  return (
    <DevicePage
      lead={
        why === null
          ? `${props.need} Localix Code downloads it to this computer${much}.`
          : `The download did not finish. ${why}`
      }
      foot={
        <Button look="ink" block onClick={run}>
          {why === null ? 'Download' : 'Try Again'}
        </Button>
      }
    />
  )
}

/** On its way: what for, and how much of it came. */
function Downloading(props: { readonly received: number; readonly size: number | null }) {
  const { received, size } = props
  return (
    <DevicePage lead="Devices need a small program, twin. It is on its way to this computer.">
      <div className="lx-device-came">
        <ProgressBar
          share={size === null || size === 0 ? null : received / size}
          label="Downloading twin"
        />
        <p className="lx-begin-agent-about">
          {size === null ? sizeOf(received) : `${sizeOf(received)} of ${sizeOf(size)}`}
        </p>
      </div>
    </DevicePage>
  )
}

/** Something under way that takes a while: what, and how far where that is known. */
export function DeviceWaits(props: {
  readonly title: string
  readonly share: number | null
  readonly detail?: string
}) {
  return (
    <div className="lx-web-failed">
      <p className="lx-connection-title" role="status">
        {props.title}
      </p>
      <div className="lx-device-progress">
        <ProgressBar share={props.share} label={props.title} />
      </div>
      {props.detail ? <p className="lx-connection-detail">{props.detail}</p> : null}
    </div>
  )
}

type None = { readonly [K in Exclude<Devices['kind'], 'here'>]: Extract<Devices, { kind: K }> }

/** Why the computer has no devices to choose from, one answer per reason. */
const NONE: { readonly [K in keyof None]: (devices: None[K], acts: Acts) => ReactNode } = {
  missing: ({ size }, { install }) => (
    <ToDownload need="Devices need a small program, twin." {...{ size, install }} />
  ),
  old: ({ size }, { install }) => (
    <ToDownload
      need="Devices need a newer twin than the one on this computer."
      {...{ size, install }}
    />
  ),
  coming: ({ received, size }) => <Downloading {...{ received, size }} />,
  unavailable: () => (
    <DeviceSaid
      title="No devices on this computer"
      detail="Simulators, emulators and virtual machines run on a Mac with Apple silicon."
    />
  ),
  older: (_devices, { older }) => older,
  failed: ({ why }, { again }) => (
    <DeviceSaid title="The devices could not be read" detail={why}>
      <Button onClick={again}>Try Again</Button>
    </DeviceSaid>
  ),
}

export function NoDevices(props: Acts & { readonly devices: Exclude<Devices, { kind: 'here' }> }) {
  return (NONE[props.devices.kind] as (devices: Devices, acts: Acts) => ReactNode)(
    props.devices,
    props,
  )
}
