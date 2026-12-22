/**
 * A channel's bytes read as messages (`channels/message.ts`) however the frames cut them: the
 * bodies are the ones written, in order, plain and deflated; a length the protocol refuses is
 * refused as soon as its four bytes are held; a take that throws keeps none of its bytes; and the
 * bytes copied to join a message grow with the message, not with its square.
 */
import { describe, expect, spyOn, test } from 'bun:test'
import * as fc from 'fast-check'

import { webCrypto } from '../src/browser/webcrypto.ts'
import { MessageReader, writeMessage } from '../src/channels/index.ts'
import { DATA_MOST } from '../src/channels/frame.ts'

const join = (parts: readonly Uint8Array[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((part) => [...part]))

/** `bytes` cut at each of `places` (any order, repeats give an empty piece). */
function cut(bytes: Uint8Array, places: readonly number[]): Uint8Array[] {
  const at = places.map((place) => place % (bytes.length + 1)).toSorted((a, b) => a - b)
  return [0, ...at].map((from, index) => bytes.slice(from, at[index] ?? bytes.length))
}

/** A body: anything short, or a long one that deflates (`writeMessage` deflates from 1 KiB). */
const body = fc.oneof(
  fc.uint8Array({ maxLength: 40 }),
  fc
    .record({ byte: fc.nat({ max: 255 }), length: fc.integer({ min: 1024, max: 4000 }) })
    .map(({ byte, length }) => new Uint8Array(length).fill(byte)),
)

/** What a take of `bytes` was refused with; null when it was taken. */
const refusal = (reader: MessageReader, bytes: Uint8Array): Promise<string | null> =>
  reader.take(bytes).then(
    () => null,
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

const PAST = 32 * 1024 * 1024 + 2
const lengthOf = (length: number): Uint8Array => {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, length)
  return out
}

describe('messages cut anywhere', () => {
  test('are read as they were written, in order', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ body, deflate: fc.boolean() }), { minLength: 1, maxLength: 6 }),
        fc.array(fc.nat(), { maxLength: 24 }),
        async (messages, places) => {
          const written = await Promise.all(
            messages.map((message) => writeMessage(webCrypto, message.body, message.deflate)),
          )
          const reader = new MessageReader(webCrypto)
          const read: Uint8Array[] = []
          for (const piece of cut(join(written), places)) read.push(...(await reader.take(piece)))
          expect(read).toEqual(messages.map((message) => message.body))
        },
      ),
    )
  })

  test('a length the protocol refuses is refused with its fourth byte, however it is cut', async () => {
    for (const [length, why] of [
      [0, 'a message with no flags'],
      [PAST, 'a message past 32 MiB'],
    ] as const) {
      const reader = new MessageReader(webCrypto)
      const [first, second] = cut(lengthOf(length), [3])
      expect(await refusal(reader, first ?? new Uint8Array(0))).toBeNull()
      expect(await refusal(reader, second ?? new Uint8Array(0))).toBe(why)
      expect(await refusal(new MessageReader(webCrypto), lengthOf(length))).toBe(why)
    }
  })

  test('an unknown flag is refused once its message is whole', async () => {
    const reader = new MessageReader(webCrypto)
    expect(await refusal(reader, join([lengthOf(2), Uint8Array.of(2)]))).toBeNull()
    expect(await refusal(reader, Uint8Array.of(7))).toBe('a message with an unknown flag')
  })

  test('a take that throws keeps none of its bytes, and what was held before it stays', async () => {
    const whole = await writeMessage(webCrypto, Uint8Array.of(1, 2, 3), false)
    const reader = new MessageReader(webCrypto)
    await reader.take(whole.slice(0, 6))
    // The rest of the message, then a length of zero: refused, and the message goes with it.
    expect(await refusal(reader, join([whole.slice(6), lengthOf(0)]))).toBe(
      'a message with no flags',
    )
    expect(await reader.take(whole.slice(6))).toEqual([Uint8Array.of(1, 2, 3)])
  })

  test('a take while another inflates starts from what was held before both', async () => {
    const plain = await writeMessage(webCrypto, Uint8Array.of(9), false)
    const packed = await writeMessage(webCrypto, new Uint8Array(2000).fill(5), true)
    const reader = new MessageReader(webCrypto)
    const inflating = reader.take(join([packed, plain.slice(0, 3)]))
    expect(await reader.take(plain)).toEqual([Uint8Array.of(9)])
    expect(await inflating).toEqual([new Uint8Array(2000).fill(5)])
    // The one that inflated ended last: what it left is what is held.
    expect(await reader.take(plain.slice(3))).toEqual([Uint8Array.of(9)])
  })
})

/** The bytes `run` copies by a typed array's `set` and `slice`, the two the reader joins with. */
async function copied(run: () => Promise<unknown>): Promise<number> {
  const typed = Object.getPrototypeOf(Uint8Array.prototype) as Uint8Array
  const [set, slice] = [spyOn(typed, 'set'), spyOn(typed, 'slice')]
  try {
    await run()
    const joined = set.mock.calls.reduce((sum, [from]) => sum + from.length, 0)
    const cuts = slice.mock.results.reduce(
      (sum, result) => sum + (result.type === 'return' ? result.value.length : 0),
      0,
    )
    return joined + cuts
  } finally {
    set.mockRestore()
    slice.mockRestore()
  }
}

test('a message in the frames a channel carries costs copies in step with its size', async () => {
  for (const frames of [16, 64, 256]) {
    const message = await writeMessage(webCrypto, new Uint8Array(frames * DATA_MOST), false)
    const pieces: Uint8Array[] = []
    for (let at = 0; at < message.length; at += DATA_MOST)
      pieces.push(message.slice(at, at + DATA_MOST))
    const reader = new MessageReader(webCrypto)
    const read: Uint8Array[] = []
    const bytes = await copied(async () => {
      for (const piece of pieces) read.push(...(await reader.take(piece)))
    })
    expect(read.map((one) => one.length)).toEqual([frames * DATA_MOST])
    expect(bytes).toBeGreaterThanOrEqual(message.length)
    expect(bytes / message.length).toBeLessThanOrEqual(3)
  }
})
