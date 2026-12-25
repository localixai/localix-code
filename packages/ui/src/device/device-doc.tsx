/**
 * A device as a document of a work session (TERM-183), beside its terminals and web pages. New
 * Device opens a tab that offers the computer's devices; one chosen, the tab is that device's: Start
 * while it is stopped, its live screen once it runs, and why when the screen ended. The devices are
 * the computer's (`device-list.ts`), so one started in another window or on a phone is running here
 * too. Where the host has no way to them, the tab says so.
 */
import type { Device, Devices, DeviceState } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect } from 'react'

import { Button } from '../controls/button.tsx'
import { showToast } from '../toast/store.ts'
import { DeviceChoice } from './device-choice.tsx'
import { deviceIn, deviceList, raise, useDevices } from './device-list.ts'
import { screenOf } from './device-keeper.tsx'
import type { Attempt } from './device-said.tsx'
import { DeviceSaid, DeviceWaits, NoDevices, useAttempt } from './device-said.tsx'
import { DeviceScreen } from './device-screen.tsx'
import type { DevicesPort } from './devices-port.ts'
import { useDevicesPort } from './devices-port.ts'

/** The computer's devices to choose from, or why there are none. */
function Choice(props: {
  readonly port: DevicesPort
  readonly devices: Devices | null
  readonly choose: (id: string) => void
  readonly older: ReactNode
}) {
  const { port, devices, choose, older } = props
  const install = useAttempt(port.install)
  return devices === null || 'devices' in devices ? (
    <DeviceChoice
      {...{ port, devices }}
      choose={(id) => {
        choose(id)
        const device = deviceIn(devices, id)
        if (device !== null) raise(port, device)
      }}
    />
  ) : (
    <NoDevices {...{ devices, install, older }} again={deviceList(port).read} />
  )
}

/** A device's screen, opened as it is first drawn. */
function Running(props: {
  readonly port: DevicesPort
  readonly device: Device
  readonly again: () => void
}) {
  const { port, device, again } = props
  const screen = screenOf(port, device.id)
  // A screen that ended before the device was started again is opened anew.
  useEffect(() => screen.again(), [screen])
  const stop = () =>
    void port
      .stop(device.id)
      .then((why) =>
        why === null
          ? undefined
          : showToast(`${device.name} did not stop`, 'calm', { detail: why }),
      )
  return (
    <DeviceScreen
      screen={screen}
      name={device.name}
      os={device.os}
      stop={stop}
      ended={(why) => <Ended why={why} again={screen.again} read={again} />}
    />
  )
}

/** The screen ended: the devices are read again, for the device was most likely stopped. */
function Ended(props: {
  readonly why: string | null
  readonly again: () => void
  readonly read: () => void
}) {
  const { read } = props
  useEffect(read, [read])
  return (
    <DeviceSaid title="The screen ended" detail={props.why}>
      <Button onClick={props.again}>Open Again</Button>
    </DeviceSaid>
  )
}

function Stopped({ device, start }: { readonly device: Device; readonly start: Attempt }) {
  const { why, run } = start
  return (
    <DeviceSaid
      title={why === null ? `${device.name} is stopped` : `${device.name} did not start`}
      detail={why}
    >
      <Button look="ink" onClick={run}>
        Start
      </Button>
    </DeviceSaid>
  )
}

const DEVICE: {
  readonly [S in DeviceState]: (of: {
    readonly port: DevicesPort
    readonly device: Device
    readonly start: Attempt
    readonly again: () => void
  }) => ReactNode
} = {
  running: ({ port, device, again }) => <Running {...{ port, device, again }} />,
  stopped: ({ device, start }) => <Stopped {...{ device, start }} />,
  starting: ({ device }) => <DeviceWaits title={`Starting ${device.name}`} share={null} />,
}

const UNDER_WAY: { readonly [S in DeviceState]: boolean } = {
  running: false,
  stopped: false,
  starting: true,
}

function OneDevice(props: {
  readonly port: DevicesPort
  readonly id: string
  readonly choose: (id: string) => void
  readonly older: ReactNode
}) {
  const { port, id, older } = props
  const devices = useDevices(port)
  const again = deviceList(port).read
  const device = deviceIn(devices, id)
  const start = useAttempt(() => port.start(id))
  // One under way already, asked for elsewhere or just made: a second ask waits for the same start,
  // so this tab hears why it did not come about.
  const starting = device !== null && UNDER_WAY[device.state]
  useEffect(() => {
    if (starting) start.run()
  }, [starting])
  if (device !== null) return DEVICE[device.state]({ port, device, again, start })
  if (devices !== null && 'devices' in devices)
    return <DeviceSaid title={`${id} is no longer on this computer`} />
  return <Choice {...{ port, devices, older }} choose={props.choose} />
}

function Devices(props: {
  readonly port: DevicesPort
  readonly choose: (id: string) => void
  readonly older: ReactNode
}) {
  const { port, choose, older } = props
  const devices = useDevices(port)
  return <Choice {...{ port, devices, choose, older }} />
}

/** Device `id`, or the choice of one; `choose` makes the tab that device's, and `older` stands there
 *  where the computer's localixd is from before devices. */
export function DeviceDoc(props: {
  readonly id: string | null
  readonly choose: (id: string) => void
  readonly older: ReactNode
}) {
  const port = useDevicesPort()
  const { id, choose, older } = props
  return (
    <div className="lx-device">
      {port === null ? (
        <DeviceSaid title="Devices open in Localix Code on a computer" />
      ) : id === null ? (
        <Devices {...{ port, choose, older }} />
      ) : (
        <OneDevice key={id} {...{ port, id, choose, older }} />
      )}
    </div>
  )
}
