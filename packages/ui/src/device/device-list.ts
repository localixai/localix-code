/**
 * The computer's devices as every tab of the window reads them: asked for as a tab first shows,
 * heard as any client starts or stops one, and read again when a screen ends (a device stopped by
 * hand says nothing else) and as the person comes back to the window: one an agent or a terminal
 * started by `twin` is told by nobody. One list per computer, followed only while something shows
 * it; what only names a device (its tab's glyph) overhears it and asks for nothing.
 */
import type { Device, Devices } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

import type { DevicesPort } from './devices-port.ts'

interface List {
  readonly get: () => Devices | null
  readonly subscribe: (listener: () => void) => () => void
  /** Hears the list while something else follows it. */
  readonly overhear: (listener: () => void) => () => void
  readonly read: () => void
}

function listOf(port: DevicesPort): List {
  let now: Devices | null = null
  let asked = 0
  let stop: (() => void) | null = null
  let followers = 0
  const listeners = new Set<() => void>()
  const heard = (devices: Devices): void => {
    now = devices
    for (const listener of listeners) listener()
  }
  const read = (): void => {
    const turn = (asked += 1)
    void port.list().then((devices) => {
      // A change told while the answer was on its way is the newer word.
      if (turn === asked) heard(devices)
    })
  }
  const told = (devices: Devices): void => {
    asked += 1
    heard(devices)
  }
  const overhear = (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  return {
    get: () => now,
    read,
    overhear,
    subscribe: (listener) => {
      const leaveList = overhear(listener)
      followers += 1
      if (stop === null) {
        const leave = port.watch(told, read)
        window.addEventListener('focus', read)
        stop = () => {
          leave()
          window.removeEventListener('focus', read)
        }
        read()
      }
      return () => {
        leaveList()
        followers -= 1
        if (followers > 0) return
        stop?.()
        stop = null
      }
    },
  }
}

const lists = new WeakMap<DevicesPort, List>()

export function deviceList(port: DevicesPort): List {
  const list = lists.get(port) ?? listOf(port)
  lists.set(port, list)
  return list
}

/** The devices; null until the computer first answered. */
export function useDevices(port: DevicesPort): Devices | null {
  const list = deviceList(port)
  return useSyncExternalStore(list.subscribe, list.get)
}

const NOWHERE = { overhear: () => () => undefined, get: () => null }

/** The devices as something else on the page has them now; null while nothing has asked. */
export function useKnownDevices(port: DevicesPort | null): Devices | null {
  const list = port === null ? NOWHERE : deviceList(port)
  return useSyncExternalStore(list.overhear, list.get)
}

/** Device `id` of `devices`; null when it is not there. */
export const deviceIn = (devices: Devices | null, id: string): Device | null =>
  devices !== null && 'devices' in devices
    ? (devices.devices.find((each) => each.id === id) ?? null)
    : null

/** Whether a device is to be started before its screen is there. */
const STILL: { readonly [S in Device['state']]: boolean } = {
  running: false,
  starting: false,
  stopped: true,
}

/** Starts a stopped device a person went to: its tab follows the start and says why it failed. */
export function raise(port: DevicesPort, device: Device): void {
  if (STILL[device.state]) void port.start(device.id)
}
