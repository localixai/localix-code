/**
 * What the `window` tool does with a device of the computer (a simulator, an emulator, a virtual
 * machine): shows its live screen in a tab beside the chat, started first where it is stopped, so a
 * person who asks an agent for an iPhone has it where they talk. The tab is the person's to touch;
 * the agent touches and reads the same device by the `twin` command in a shell, and is told so.
 */
import type { Device, Devices, DeviceState } from '@localix-code/contracts'

import type { Request } from '../daemon-files.ts'
import { listDevices, startDevice } from '../devices/devices.ts'
import { textOf, waitOf } from './input.ts'

type Input = Readonly<Record<string, unknown>>

/** Shows the tab of a device, or of the choice of one (null); its key. */
type Show = (id: string | null) => string

/** The longest an `open` waits for a device to start: an emulator from nothing takes minutes, and
 *  its tab shows the start by itself. */
const START_MS = 20_000

type None = Exclude<Devices, { kind: 'here' }>

/** What an agent is told where there are no devices to open, by the reason; `tab` where the tab of
 *  devices has something for the person to do about it. */
const NONE: { readonly [K in None['kind']]: { readonly tab: boolean; readonly why: string } } = {
  missing: {
    tab: true,
    why: 'devices need a small program, twin, that is not on this computer yet: the tab now open offers its download to the person',
  },
  old: {
    tab: true,
    why: 'the twin on this computer is too old for devices: the tab now open offers a newer one to the person',
  },
  coming: {
    tab: true,
    why: 'the program devices need is being downloaded: the tab now open shows how far',
  },
  older: {
    tab: true,
    why: 'the localixd at work is from before devices: the tab now open offers its restart to the person',
  },
  unavailable: {
    tab: false,
    why: 'this computer runs no devices: they need a Mac with Apple silicon',
  },
  failed: { tab: false, why: 'the devices could not be read' },
}

/** Why no device was opened, the tab that has something to do about it shown. */
function refusal(devices: None, show: Show): Error {
  const { tab, why } = NONE[devices.kind]
  if (tab) show(null)
  return new Error('why' in devices ? `${why}: ${devices.why}` : why)
}

const named = ({ name, os, state }: Device): string => `${name} (${os}, ${state})`

/** Whether a device's screen can be opened as it is. */
const RUNS: { readonly [S in DeviceState]: boolean } = {
  running: true,
  starting: false,
  stopped: false,
}

/** The systems as a person says them. */
const SYSTEMS: Readonly<Record<string, string>> = {
  iphone: 'ios',
  ios: 'ios',
  android: 'android',
  mac: 'macos',
  macos: 'macos',
  linux: 'linux',
}

/** The only one of `devices`, else the only one of them that runs. */
function only(devices: readonly Device[]): Device | null {
  const run = devices.filter((each) => RUNS[each.state])
  const [one, more] = devices.length === 1 ? devices : run
  return more === undefined ? (one ?? null) : null
}

/** The device asked for: by its name, else by its system (`iphone`) where that says which, else
 *  the only one there is. */
function chosen(devices: readonly Device[], asked: string | null): Device | null {
  if (asked === null) return only(devices)
  const name = asked.trim().toLowerCase()
  const by = devices.find((each) => [each.id, each.name].some((of) => of.toLowerCase() === name))
  return by ?? only(devices.filter((each) => each.os === SYSTEMS[name]))
}

/** How the agent works in the device itself. */
const ownHands = (id: string): string =>
  `The person sees and touches it there. To act in it yourself, run \`twin\` in a shell: \`twin screenshot ${id}\`, \`twin click ${id} <x> <y>\`, \`twin type ${id} <text>\`.`

/** Starts `device`, waiting no longer than the input asks; how it stands then. */
async function started(request: Request, device: Device, input: Input): Promise<string> {
  if (RUNS[device.state]) return 'its live screen is in the tab'
  const wait = Math.max(START_MS, waitOf(input))
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>((said) => {
    timer = setTimeout(() => said('late'), wait)
  })
  const why = await Promise.race([startDevice(request, device.id), late])
  clearTimeout(timer)
  if (why === 'late')
    return 'it is still starting, and its live screen comes into the tab by itself'
  if (why !== null) throw new Error(`${device.name} did not start: ${why}`)
  return 'it was started, and its live screen is in the tab'
}

/** `open` of a device: its tab beside the chat, the device started where it is stopped. */
export async function openDevice(request: Request, show: Show, input: Input): Promise<string> {
  const devices = await listDevices(request)
  if (!('devices' in devices)) throw refusal(devices, show)
  const asked = textOf(input, 'device')
  const device = chosen(devices.devices, asked)
  if (device === null) {
    const there = devices.devices.map(named).join(', ')
    if (there === '')
      return `${show(null)} (device): no device on this computer yet; the tab offers the person to make one`
    const which = asked === null ? '`device` says which one' : `no one device is ${asked}`
    throw new Error(`${which}: ${there}`)
  }
  const key = show(device.id)
  return `${key} (device): ${device.name}, ${device.os}; ${await started(request, device, input)}. ${ownHands(device.id)}`
}

/** What a call that types into a device's tab, or pictures it, is told. */
export const notHere = (id: string): Error =>
  new Error(`the tab of ${id} is the person's to touch. ${ownHands(id)}`)
