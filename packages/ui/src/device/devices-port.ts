/**
 * The computer's devices with a screen as the host gives them (TERM-183): its virtual machines,
 * emulators and simulators, listed, started and stopped, and each one's live screen. The host draws
 * the pictures on a canvas of its own and carries what the person does; the ui lays the canvas out,
 * says how many pixels it shows and when nobody sees it. None where the host has no way to them.
 */
import type { Devices, Made, MadeSystem, ScreenAct, ScreenState } from '@localix-code/contracts'
import { createContext, useContext } from 'react'

/** A device's screen while a tab of it is open. */
export interface LiveScreen {
  /** Where its pictures are drawn, kept with its last one while it is out of sight. */
  readonly canvas: HTMLCanvasElement
  readonly now: () => ScreenState
  readonly follow: (listener: () => void) => () => void
  /** In sight, at so many pixels of the display. */
  readonly show: (width: number, height: number) => void
  /** Out of sight: nothing comes and nothing is held but the canvas. */
  readonly hide: () => void
  readonly act: (act: ScreenAct) => void
  /** Opens an ended screen anew. */
  readonly again: () => void
  readonly close: () => void
}

export interface DevicesPort {
  readonly list: () => Promise<Devices>
  /** Null once its screen can be opened, else why not. */
  readonly start: (id: string) => Promise<string | null>
  /** Makes a device and starts it; how the start ends is `start`'s to say. */
  readonly create: (os: MadeSystem) => Promise<Made>
  readonly stop: (id: string) => Promise<string | null>
  /** Deletes a device with all that is in it. */
  readonly remove: (id: string) => Promise<string | null>
  /** Downloads the program that runs them; null once it is there, else why not. */
  readonly install: () => Promise<string | null>
  /** Hears the devices as any client changes them, and `again` when they are to be read anew. */
  readonly watch: (heard: (devices: Devices) => void, again: () => void) => () => void
  readonly screen: (id: string) => LiveScreen
}

export const DevicesContext = createContext<DevicesPort | null>(null)

/** The host's way to the computer's devices, or null where it has none. */
export const useDevicesPort = (): DevicesPort | null => useContext(DevicesContext)
