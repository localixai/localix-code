/**
 * A device's screen on the wire: messages put together from bytes cut anywhere, each read as the
 * contract writes it (big-endian, the picture's number and moment before its bytes), one of a type
 * not known passed over; and what a viewer says, byte for byte.
 */
import { describe, expect, test } from 'bun:test'

import type { FromScreen, ToScreen } from '../src/devices/wire.ts'
import { Messages, messageOf, NotAScreen } from '../src/devices/wire.ts'
import { config, message, picture } from './support/screen.ts'

const readAll = (parts: readonly Uint8Array[]): readonly FromScreen[] => {
  const messages = new Messages()
  return parts.flatMap((part) => [...messages.read(part)])
}

const bytes = (...parts: readonly Uint8Array[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((part) => [...part]))

const said = bytes(
  message(1, config({ screen: { width: 1206, height: 2622, scale: 3, corner: 104 } })),
  picture(2, 7, 1_766_000_000_123.5, [9, 8, 7]),
  message(99, { of: 'a newer twin' }),
  picture(3, 8, 1_766_000_000_140, [6]),
  message(4, { kind: 'refused', why: 'no such button' }),
  message(4, { kind: 'ended', why: 'it was stopped' }),
)

describe('what a screen says', () => {
  test('is the same however its bytes are cut', () => {
    const whole = readAll([said])
    expect(whole).toEqual([
      {
        kind: 'config',
        config: {
          codec: 'avc1.64002a',
          width: 804,
          height: 1740,
          screen: { width: 1206, height: 2622, corner: 104 },
          os: 'ios',
          name: 'phone',
          description: Uint8Array.of(1, 100, 0, 42),
        },
      },
      {
        kind: 'picture',
        whole: true,
        number: 7,
        made: 1_766_000_000_123.5,
        data: Uint8Array.of(9, 8, 7),
      },
      {
        kind: 'picture',
        whole: false,
        number: 8,
        made: 1_766_000_000_140,
        data: Uint8Array.of(6),
      },
      { kind: 'refused', why: 'no such button' },
      { kind: 'ended', why: 'it was stopped' },
    ])
    for (const step of [1, 2, 3, 5, 7, 64]) {
      const parts = []
      for (let at = 0; at < said.length; at += step) parts.push(said.slice(at, at + step))
      expect(readAll(parts)).toEqual([...whole])
    }
  })

  test('is refused when it is no screen', () => {
    for (const wrong of [
      Uint8Array.of(0, 0, 0, 0, 1),
      Uint8Array.of(255, 255, 255, 255, 2),
      message(1, { ...config(), width: 0 }),
      message(1, 'words'),
      Uint8Array.of(0, 0, 0, 3, 2, 1, 1),
    ])
      expect(() => readAll([wrong])).toThrow(NotAScreen)
  })
})

/** A message as the device reads it: its type and body. */
const read = (act: ToScreen) => {
  const sent = messageOf(act)
  const view = new DataView(sent.buffer)
  expect(view.getUint32(0)).toBe(sent.length - 4)
  const body = new TextDecoder().decode(sent.subarray(5))
  return [view.getUint8(4), body === '' ? null : JSON.parse(body)]
}

test('what a viewer says is the contract’s, byte for byte', () => {
  expect(read({ kind: 'size', width: 804, height: 1740 })).toEqual([
    16,
    { width: 804, height: 1740 },
  ])
  expect(read({ kind: 'drawn', number: 9 })).toEqual([17, { number: 9 }])
  expect(read({ kind: 'pause' })).toEqual([18, null])
  expect(read({ kind: 'resume' })).toEqual([19, null])
  expect(read({ kind: 'whole' })).toEqual([20, null])
  const down = { id: 1, phase: 'down', x: 0.5, y: 0.25, button: 0 } as const
  expect(read({ kind: 'pointer', ...down })).toEqual([21, down])
  const wheel = { x: 0.5, y: 0.5, dx: 0, dy: 0.1 }
  expect(read({ kind: 'scroll', ...wheel })).toEqual([22, wheel])
  const key = { down: true, code: 'KeyA', key: 'a' }
  expect(read({ kind: 'press', ...key })).toEqual([23, key])
  expect(read({ kind: 'text', text: 'Привет' })).toEqual([24, { text: 'Привет' }])
  expect(read({ kind: 'button', name: 'home' })).toEqual([25, { name: 'home' }])
})
