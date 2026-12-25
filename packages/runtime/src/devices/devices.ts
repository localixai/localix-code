/**
 * The computer's devices with a screen through localixd (`_ai.localix/screens/*`, TERM-183), as a
 * window shows them: listed, started, stopped, heard of as any client starts or stops one, and the
 * way to one's live screen. On this computer the way is an address of its loopback, which whoever
 * draws the pictures opens itself; from elsewhere it is a byte stream of the connection (localixd
 * `docs/channels.md`, "Screens"). A refusal comes back as one sentence for the person, never thrown.
 */
import type { Device, Devices, DeviceState, Made, MadeSystem } from '@localix-code/contracts'
import { DEVICE_STATES } from '@localix-code/contracts'
import type { ScreensListResult } from '@localix-ai/localixd-sdk'
import { codes, RpcError } from '@localix-ai/localixd-sdk'

import type { Request } from '../daemon-files.ts'
import type { StreamSource } from '../files/link.ts'
import type { HostNotes } from '../host-notes.ts'
import { describeError } from '../log.ts'
import type { WayEnd } from './way-end.ts'
import { sentence } from './way-end.ts'

/** What a byte stream of a screen tells. */
export interface ScreenHeard {
  /** Bytes of the screen; `taken` lets as many more come. */
  readonly bytes: (bytes: Uint8Array, taken: () => void) => void
  readonly ended: (end: WayEnd) => void
}

/** The way to a screen: an address a WebSocket is opened at, or a byte stream asked for here. */
export type ScreenWay =
  | { readonly address: string }
  | {
      readonly stream: (heard: ScreenHeard) => {
        readonly send: (bytes: Uint8Array) => void
        readonly close: () => void
      }
    }
  | { readonly none: WayEnd }

export interface DeviceCalls {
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
  /** Hears the devices as any client changes them, and `again` on each connection made. */
  readonly watch: (heard: (devices: Devices) => void, again: () => void) => () => void
  readonly way: (id: string) => Promise<ScreenWay>
}

const isState = (state: string): state is DeviceState =>
  (DEVICE_STATES as readonly string[]).includes(state)

const deviceOf = ({
  id,
  name,
  os,
  state,
  image,
}: ScreensListResult['devices'][number]): Device => ({
  id,
  name,
  os,
  // A state a newer localixd added is none a person can act on here.
  state: isState(state) ? state : 'stopped',
  image: image ?? null,
})

/** How the devices' program stands, by localixd's word; a word it added since is as `here`. */
const TWIN: Readonly<Record<string, (said: ScreensListResult) => Devices>> = {
  missing: ({ size }) => ({ kind: 'missing', size: size ?? null }),
  old: ({ size }) => ({ kind: 'old', size: size ?? null }),
  coming: ({ received, size }) => ({
    kind: 'coming',
    received: received ?? 0,
    size: size ?? null,
  }),
  unavailable: () => ({ kind: 'unavailable' }),
}

const devicesSaid = (said: ScreensListResult): Devices =>
  TWIN[said.twin]?.(said) ?? {
    kind: 'here',
    devices: said.devices.map(deviceOf),
  }

/** localixd's own words for a refusal, where it gave any. */
function whyOf(error: unknown): string {
  const data = error instanceof RpcError ? error.data : null
  const reason =
    typeof data === 'object' && data !== null ? (data as { reason?: unknown }).reason : null
  return typeof reason === 'string' && error instanceof RpcError && REASONED.has(error.code)
    ? sentence(reason)
    : describeError(error)
}

/** The codes whose reason is words; any other's is a name (`not-here`). */
const REASONED: ReadonlySet<number> = new Set([codes.invalidRequest, codes.internalError])

const isOlder = (error: unknown): boolean =>
  error instanceof RpcError && error.code === codes.methodNotFound

const NOT_ALLOWED = 'This device may not open a shell on this computer, so it sees no screens here.'

/** How a stream closed, by the protocol's codes: the connection's own go, and what the person is
 *  told of the rest. */
const ENDS: Readonly<Record<number, (reason: string) => WayEnd>> = {
  0: () => ({ over: null }),
  403: () => ({ over: NOT_ALLOWED }),
  404: () => ({ over: 'Localix Code on this computer needs an update to show screens.' }),
  502: (reason) => ({ over: sentence(reason) }),
  503: () => ({ lost: true }),
  /** The connection went (`transport-relay`'s `STREAM_LOST`). */
  4503: () => ({ lost: true }),
}

/** The computer's devices now, or why there are none to say. */
export const listDevices = (request: Request): Promise<Devices> =>
  request('_ai.localix/screens/list', {}).then(devicesSaid, (error: unknown) =>
    isOlder(error) ? { kind: 'older' } : { kind: 'failed', why: whyOf(error) },
  )

/** Device `id` started: null once its screen can be opened, else why not. */
export const startDevice = (request: Request, id: string): Promise<string | null> =>
  done(request('_ai.localix/screens/start', { id }))

const done = (call: Promise<unknown>): Promise<string | null> => call.then(() => null, whyOf)

/** The way of device `id` over a connection of `source`, now or once one stands. */
const streamed = (source: StreamSource, id: string) =>
  new Promise<ScreenWay>((found) => {
    source.standing((link) =>
      found({
        stream: (heard) => {
          const stream = link.open(
            'screen',
            { device: id },
            {
              accepted: () => undefined,
              bytes: (bytes) => heard.bytes(bytes, () => stream.grant(bytes.length)),
              done: () => stream.end(),
              closed: (code, reason) =>
                heard.ended(ENDS[code]?.(reason) ?? { over: sentence(reason) }),
            },
          )
          return { send: stream.send, close: stream.close }
        },
      }),
    )
  })

export function devicesOf(
  request: Request,
  notes: Pick<HostNotes, 'onScreensChanged' | 'onConnected'>,
  streams: StreamSource | null,
): DeviceCalls {
  return {
    list: () => listDevices(request),
    start: (id) => startDevice(request, id),
    create: (os) =>
      request('_ai.localix/screens/create', { os }).then(
        ({ id }) => ({ id }),
        (error: unknown) => ({ why: whyOf(error) }),
      ),
    stop: (id) => done(request('_ai.localix/screens/stop', { id })),
    remove: (id) => done(request('_ai.localix/screens/remove', { id })),
    install: () => done(request('_ai.localix/screens/install', {})),
    watch: (heard, again) => {
      const stops = [
        notes.onScreensChanged((note) => heard(devicesSaid(note))),
        notes.onConnected(again),
      ]
      return () => {
        for (const stop of stops) stop()
      }
    },
    way: (id) =>
      streams === null
        ? request('_ai.localix/screens/open', { id }).then(
            ({ url }): ScreenWay => ({ address: url }),
            (error: unknown): ScreenWay => ({
              none: error instanceof RpcError ? { over: whyOf(error) } : { lost: true },
            }),
          )
        : streamed(streams, id),
  }
}
