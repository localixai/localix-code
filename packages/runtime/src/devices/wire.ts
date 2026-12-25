/**
 * A device's screen on the wire (TERM-183): messages each way, `length (u32, big-endian: type and
 * body) || type (u8) || body`, from the program that runs the device and to it. The bytes come cut
 * anywhere, so `Messages` puts them together; a picture's own bytes are copied once at most, and not
 * at all where they came in one piece. Types not known here are passed over, as the other side does.
 */
import type { ScreenAct } from '@localix-code/contracts'

import { bytesOf } from '../base64.ts'

/** What a screen's pictures are, sent first and again whenever any of it changes. */
export interface ScreenConfig {
  /** The codec's name as WebCodecs takes it. */
  readonly codec: string
  /** The pictures' pixels. */
  readonly width: number
  readonly height: number
  /** The device's own pixels: the pictures are never larger; and how round its glass is at the
   *  corners in them, 0 where it does not say. */
  readonly screen: { readonly width: number; readonly height: number; readonly corner: number }
  readonly os: string
  readonly name: string
  /** The codec's own record (`avcC`), which a decoder is made with. */
  readonly description: Uint8Array
}

export type FromScreen =
  | { readonly kind: 'config'; readonly config: ScreenConfig }
  | {
      readonly kind: 'picture'
      /** It needs no picture before it. */
      readonly whole: boolean
      readonly number: number
      /** When the device drew it, in ms since the epoch on the computer's clock. */
      readonly made: number
      readonly data: Uint8Array
    }
  | { readonly kind: 'ended'; readonly why: string }
  /** An input the device did not take. */
  | { readonly kind: 'refused'; readonly why: string }

export type ToScreen =
  | ScreenAct
  | { readonly kind: 'size'; readonly width: number; readonly height: number }
  | { readonly kind: 'drawn'; readonly number: number }
  | { readonly kind: 'pause' }
  | { readonly kind: 'resume' }
  | { readonly kind: 'whole' }

const HEAD = 5
/** No picture is near it: a length past it is not this protocol's. */
const MOST = 32 * 1024 * 1024
/** A picture's number and moment, before its bytes. */
const PICTURE_HEAD = 12

const words = new TextDecoder()
const letters = new TextEncoder()

const viewOf = (bytes: Uint8Array): DataView =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** The bytes are not a screen's: nothing after them can be read. */
export class NotAScreen extends Error {
  override readonly name = 'NotAScreen'
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const size = (value: unknown): number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0

function objectOf(body: Uint8Array): Readonly<Record<string, unknown>> {
  try {
    const value: unknown = JSON.parse(words.decode(body))
    if (typeof value === 'object' && value !== null) return value as Record<string, unknown>
  } catch {
    // Said below, as for an answer of another shape.
  }
  throw new NotAScreen('a message that is no object')
}

function configOf(body: Uint8Array): FromScreen {
  const said = objectOf(body)
  const [width, height] = [size(said['width']), size(said['height'])]
  const own = (
    typeof said['screen'] === 'object' && said['screen'] !== null ? said['screen'] : {}
  ) as Readonly<Record<string, unknown>>
  const [codec, description] = [text(said['codec']), text(said['description'])]
  if (width === 0 || height === 0 || codec === '') throw new NotAScreen('a picture of no size')
  return {
    kind: 'config',
    config: {
      codec,
      width,
      height,
      screen: {
        width: size(own['width']) || width,
        height: size(own['height']) || height,
        corner: size(own['corner']),
      },
      os: text(said['os']),
      name: text(said['name']),
      description: bytesOf(description),
    },
  }
}

const pictureOf =
  (whole: boolean) =>
  (body: Uint8Array): FromScreen => {
    if (body.length <= PICTURE_HEAD) throw new NotAScreen('a picture with no bytes')
    const view = viewOf(body)
    return {
      kind: 'picture',
      whole,
      number: view.getUint32(0),
      made: view.getFloat64(4),
      data: body.subarray(PICTURE_HEAD),
    }
  }

const saidOf = (body: Uint8Array): FromScreen | null => {
  const said = objectOf(body)
  const why = text(said['why'])
  const kinds: Readonly<Record<string, FromScreen>> = {
    ended: { kind: 'ended', why },
    refused: { kind: 'refused', why },
  }
  return kinds[text(said['kind'])] ?? null
}

const READS: Readonly<Record<number, (body: Uint8Array) => FromScreen | null>> = {
  1: configOf,
  2: pictureOf(true),
  3: pictureOf(false),
  4: saidOf,
}

/** Puts messages together from bytes cut anywhere. */
export class Messages {
  private readonly head = new Uint8Array(HEAD)
  private headed = 0
  private body: Uint8Array | null = null
  private filled = 0

  /** The messages `bytes` end, in order; throws `NotAScreen` for bytes that are none. */
  read(bytes: Uint8Array): readonly FromScreen[] {
    const ended: FromScreen[] = []
    let at = 0
    while (at < bytes.length) {
      if (this.headed < HEAD) {
        const taken = bytes.subarray(at, at + HEAD - this.headed)
        this.head.set(taken, this.headed)
        this.headed += taken.length
        at += taken.length
        if (this.headed < HEAD) break
      }
      const length = viewOf(this.head).getUint32(0) - 1
      if (length < 0 || length > MOST) throw new NotAScreen(`a message of ${length} bytes`)
      const left = length - this.filled
      const part = bytes.subarray(at, at + left)
      at += part.length
      if (part.length < length) {
        this.body ??= new Uint8Array(length)
        this.body.set(part, this.filled)
      }
      this.filled += part.length
      if (this.filled < length) break
      const read = READS[this.head[HEAD - 1] ?? 0]?.(this.body ?? part)
      this.headed = 0
      this.filled = 0
      this.body = null
      if (read) ended.push(read)
    }
    return ended
  }
}

const TYPES: { readonly [K in ToScreen['kind']]: number } = {
  size: 16,
  drawn: 17,
  pause: 18,
  resume: 19,
  whole: 20,
  pointer: 21,
  scroll: 22,
  press: 23,
  text: 24,
  button: 25,
}

/** The messages that say all by their type. */
const BARE: ReadonlySet<ToScreen['kind']> = new Set(['pause', 'resume', 'whole'])

/** One message for the device's program. */
export function messageOf(said: ToScreen): Uint8Array {
  const { kind, ...fields } = said
  const body = BARE.has(kind) ? new Uint8Array() : letters.encode(JSON.stringify(fields))
  const bytes = new Uint8Array(HEAD + body.length)
  viewOf(bytes).setUint32(0, 1 + body.length)
  bytes[HEAD - 1] = TYPES[kind]
  bytes.set(body, HEAD)
  return bytes
}
