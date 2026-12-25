/**
 * The frames of localixd `docs/channels.md`, "Frames": `type (u8) || channel (u32) || length
 * (u16) || payload`, written into bytes and read from a record's body, every shape the document
 * refuses refused (held to `crates/channels/tests/fixtures/vectors.json` with the daemon).
 */
import { type ByKind, byKind } from './by-kind.ts'

export const HEADER = 7
export const DATA_MOST = 16_384

export type Frame =
  | {
      readonly kind: 'open'
      readonly id: number
      readonly service: string
      readonly params: Uint8Array
    }
  | { readonly kind: 'accept'; readonly id: number; readonly params: Uint8Array }
  | { readonly kind: 'reject'; readonly id: number; readonly code: number; readonly reason: string }
  | { readonly kind: 'data'; readonly id: number; readonly bytes: Uint8Array }
  | { readonly kind: 'credit'; readonly id: number; readonly bytes: number }
  | { readonly kind: 'end'; readonly id: number }
  | { readonly kind: 'reset'; readonly id: number; readonly code: number; readonly reason: string }
  | { readonly kind: 'goaway'; readonly code: number; readonly reason: string }
  | { readonly kind: 'ping'; readonly bytes: Uint8Array }
  | { readonly kind: 'pong'; readonly bytes: Uint8Array }

/** A frame the protocol refuses: the stream ends `4400 protocol`. */
export class ProtocolError extends Error {}

const TYPES = [
  'open',
  'accept',
  'reject',
  'data',
  'credit',
  'end',
  'reset',
  'goaway',
  'ping',
  'pong',
] as const
type Kind = (typeof TYPES)[number]
/** A written `PING`'s first byte. */
export const PING = TYPES.indexOf('ping') + 1
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

const idOf = (frame: Frame): number => ('id' in frame ? frame.id : 0)

/** A code and its reason as a frame carries them. */
function writeCoded(code: number, reason: string): Uint8Array {
  const said = encoder.encode(reason)
  const out = new Uint8Array(2 + said.length)
  new DataView(out.buffer).setUint16(0, code)
  out.set(said, 2)
  return out
}

/** Each frame's payload, written. */
const PAYLOADS: ByKind<Frame, Uint8Array> = {
  open: (frame) => {
    const name = encoder.encode(frame.service)
    if (name.length > 255) throw new RangeError('a service name past 255 bytes')
    return Uint8Array.of(name.length, ...name, ...frame.params)
  },
  accept: (frame) => frame.params,
  reject: (frame) => writeCoded(frame.code, frame.reason),
  reset: (frame) => writeCoded(frame.code, frame.reason),
  goaway: (frame) => writeCoded(frame.code, frame.reason),
  data: (frame) => {
    if (frame.bytes.length > DATA_MOST) throw new RangeError('data past 16 KiB')
    return frame.bytes
  },
  credit: (frame) => {
    const out = new Uint8Array(4)
    new DataView(out.buffer).setUint32(0, frame.bytes)
    return out
  },
  end: () => new Uint8Array(0),
  ping: (frame) => frame.bytes,
  pong: (frame) => frame.bytes,
}

/** `frame` written as bytes. */
export function writeFrame(frame: Frame): Uint8Array {
  const payload = byKind(PAYLOADS, frame)
  if (payload.length > 0xffff) throw new RangeError('a frame past its length')
  const out = new Uint8Array(HEADER + payload.length)
  const view = new DataView(out.buffer)
  view.setUint8(0, TYPES.indexOf(frame.kind) + 1)
  view.setUint32(1, idOf(frame))
  view.setUint16(5, payload.length)
  out.set(payload, HEADER)
  return out
}

const refuse = (why: string): never => {
  throw new ProtocolError(why)
}

function text(bytes: Uint8Array): string {
  try {
    return decoder.decode(bytes)
  } catch {
    return refuse('text that is not UTF-8')
  }
}

function coded(payload: Uint8Array): { code: number; reason: string } {
  if (payload.length < 2) refuse('a code shorter than two bytes')
  return {
    code: new DataView(payload.buffer, payload.byteOffset).getUint16(0),
    reason: text(payload.subarray(2)),
  }
}

function open(id: number, payload: Uint8Array): Frame {
  const length = payload[0] ?? refuse('an open with no service')
  if (payload.length < 1 + length) refuse('an open shorter than its service name')
  const name = payload.subarray(1, 1 + length)
  if (length === 0 || name.some((b) => b < 0x21 || b > 0x7e))
    refuse('a service name that is not ASCII')
  const params = payload.subarray(1 + length)
  text(params)
  return { kind: 'open', id, service: text(name), params }
}

/** Eight bytes a ping or a pong carries. */
function eight(payload: Uint8Array): Uint8Array {
  if (payload.length !== 8) refuse('a ping that is not eight bytes')
  return payload
}

/** Each kind's frame read from its channel and payload, every shape the document refuses refused. */
const READERS: { readonly [K in Kind]: (id: number, payload: Uint8Array) => Frame } = {
  open,
  accept: (id, payload) => {
    text(payload)
    return { kind: 'accept', id, params: payload }
  },
  reject: (id, payload) => ({ kind: 'reject', id, ...coded(payload) }),
  reset: (id, payload) => ({ kind: 'reset', id, ...coded(payload) }),
  goaway: (_id, payload) => ({ kind: 'goaway', ...coded(payload) }),
  data: (id, payload) => {
    if (payload.length === 0 || payload.length > DATA_MOST)
      refuse('data of no bytes, or past 16 KiB')
    return { kind: 'data', id, bytes: payload }
  },
  credit: (id, payload) => {
    if (payload.length !== 4) refuse('credit that is not four bytes')
    const bytes = new DataView(payload.buffer, payload.byteOffset).getUint32(0)
    if (bytes === 0) refuse('credit of no bytes')
    return { kind: 'credit', id, bytes }
  },
  end: (id, payload) => {
    if (payload.length !== 0) refuse('an end that carries bytes')
    return { kind: 'end', id }
  },
  ping: (_id, payload) => ({ kind: 'ping', bytes: eight(payload) }),
  pong: (_id, payload) => ({ kind: 'pong', bytes: eight(payload) }),
}

/** The frames of the stream itself, on channel 0; every other is a channel's. */
const OWN: { readonly [K in Kind]: boolean } = {
  open: false,
  accept: false,
  reject: false,
  data: false,
  credit: false,
  end: false,
  reset: false,
  goaway: true,
  ping: true,
  pong: true,
}

/** The first frame of `bytes`, and what follows it. */
export function readFrame(bytes: Uint8Array): { frame: Frame; rest: Uint8Array } {
  if (bytes.length < HEADER) refuse('a frame shorter than its header')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const [type, id, length] = [view.getUint8(0), view.getUint32(1), view.getUint16(5)]
  if (bytes.length < HEADER + length) refuse('a frame longer than its record')
  const kind = TYPES[type - 1] ?? refuse(`an unknown frame type ${String(type)}`)
  const frame = READERS[kind](id, bytes.subarray(HEADER, HEADER + length))
  if (OWN[kind] !== (id === 0)) refuse('a frame on the wrong channel')
  return { frame, rest: bytes.subarray(HEADER + length) }
}
