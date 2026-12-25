/**
 * A viewer of a device's screen against a decoder and a device of the test's: every picture that
 * comes is answered, or the device, which lets two be on their way, would send no more; a picture
 * that needs others waits for a whole one; hidden, nothing is held; a decoder that lost its place is
 * made anew, and one that never works is said.
 */
import { describe, expect, test } from 'bun:test'

import type { MakeDecoder } from '../src/devices/viewer.ts'
import { Viewer } from '../src/devices/viewer.ts'
import { config, heardOf, message, picture } from './support/screen.ts'

type Told = Parameters<MakeDecoder>[1]

function rig(options: { readonly none?: true } = {}) {
  const sent: Uint8Array[] = []
  const said: unknown[] = []
  const decoders: { told: Told; got: number[]; open: boolean }[] = []
  const viewer = new Viewer({
    send: (bytes) => void sent.push(bytes),
    decoder: (_config, told) => {
      if (options.none) throw new Error('no such codec')
      const one = { told, got: [] as number[], open: true }
      decoders.push(one)
      return { decode: ({ number }) => void one.got.push(number), close: () => (one.open = false) }
    },
    told: (each) => void said.push(each),
  })
  return {
    viewer,
    decoders,
    said,
    /** What was sent since the last look. */
    heard: () => heardOf(sent.splice(0)),
  }
}

const DRAWN = 17
const WHOLE = 20

describe('a viewer', () => {
  test('decodes from the first whole picture on, and answers each as it is drawn', () => {
    const { viewer, decoders, said, heard } = rig()
    viewer.take(message(1, config()))
    viewer.take(picture(3, 1))
    expect(heard()).toEqual([[DRAWN, { number: 1 }]])
    viewer.take(picture(2, 2, 50))
    viewer.take(picture(3, 3, 60))
    expect(decoders[0]?.got).toEqual([2, 3])
    expect(heard()).toEqual([])
    decoders[0]?.told.drawn(2)
    decoders[0]?.told.drawn(3)
    expect(heard()).toEqual([
      [DRAWN, { number: 2 }],
      [DRAWN, { number: 3 }],
    ])
    expect(said.slice(1)).toEqual([
      { kind: 'shown', number: 2, made: 50 },
      { kind: 'shown', number: 3, made: 60 },
    ])
  })

  test('answers what was on its way as the shape changes, and hears the old decoder no more', () => {
    const { viewer, decoders, heard } = rig()
    viewer.take(message(1, config()))
    viewer.take(picture(2, 1))
    viewer.take(picture(3, 2))
    viewer.take(message(1, config({ width: 1740, height: 804 })))
    expect(decoders[0]?.open).toBe(false)
    expect(heard()).toEqual([[DRAWN, { number: 2 }]])
    viewer.take(picture(2, 3))
    decoders[0]?.told.drawn(2)
    decoders[0]?.told.lost()
    expect(heard()).toEqual([])
    decoders[1]?.told.drawn(3)
    expect(heard()).toEqual([[DRAWN, { number: 3 }]])
  })

  test('holds nothing while hidden, and goes on from a whole picture', () => {
    const { viewer, decoders, heard } = rig()
    viewer.take(message(1, config()))
    viewer.take(picture(2, 1))
    decoders[0]?.told.drawn(1)
    heard()
    viewer.pause()
    viewer.pause()
    expect(decoders[0]?.open).toBe(false)
    // One already on its way when the pause was said.
    viewer.take(picture(3, 2))
    expect(heard()).toEqual([
      [18, null],
      [DRAWN, { number: 2 }],
    ])
    viewer.resume()
    viewer.take(picture(2, 3))
    expect(decoders[1]?.got).toEqual([3])
    expect(heard()).toEqual([[19, null]])
  })
})

describe('a viewer that cannot go on', () => {
  test('asks for a whole picture when its decoder lost its place, and gives up after three', () => {
    const { viewer, decoders, said, heard } = rig()
    viewer.take(message(1, config()))
    for (const [at, number] of [1, 2, 3].entries()) {
      viewer.take(picture(2, number))
      decoders[at]?.told.lost()
    }
    expect(heard()).toEqual([
      [DRAWN, { number: 1 }],
      [WHOLE, null],
      [DRAWN, { number: 2 }],
      [WHOLE, null],
      [DRAWN, { number: 3 }],
    ])
    expect(said.at(-1)).toMatchObject({ kind: 'ended' })
    viewer.take(picture(2, 4))
    expect(heard()).toEqual([])
  })

  test('asks for a whole picture when what it drew is gone, unless hidden', () => {
    const { viewer, decoders, heard } = rig()
    viewer.take(message(1, config()))
    viewer.take(picture(2, 1))
    viewer.redraw()
    expect(decoders[0]?.open).toBe(false)
    expect(heard()).toEqual([
      [DRAWN, { number: 1 }],
      [WHOLE, null],
    ])
    viewer.pause()
    heard()
    viewer.redraw()
    expect(heard()).toEqual([])
  })

  test('leaves pictures larger than asked for undecoded, until those of the size come', () => {
    const { viewer, decoders, heard } = rig()
    viewer.size(402, 870)
    viewer.take(message(1, config()))
    viewer.take(picture(2, 1))
    expect(decoders).toEqual([])
    expect(heard()).toEqual([
      [16, { width: 402, height: 870 }],
      [DRAWN, { number: 1 }],
    ])
    viewer.take(message(1, config({ width: 400, height: 870 })))
    viewer.take(picture(2, 2))
    expect(decoders[0]?.got).toEqual([2])
  })

  test('says a size once, in even pixels', () => {
    const { viewer, heard } = rig()
    viewer.size(805, 1741)
    viewer.size(804.5, 1740)
    viewer.size(0, 0)
    expect(heard()).toEqual([
      [16, { width: 804, height: 1740 }],
      [16, { width: 2, height: 2 }],
    ])
  })

  test('says why it ended: the device’s word, bytes that are no screen, no decoder', () => {
    const stopped = rig()
    stopped.viewer.take(message(4, { kind: 'ended', why: 'it was stopped' }))
    expect(stopped.said).toEqual([{ kind: 'ended', why: 'it was stopped' }])
    const noise = rig()
    noise.viewer.take(Uint8Array.of(0, 0, 0, 0, 0))
    expect(noise.said).toMatchObject([{ kind: 'ended' }])
    const none = rig({ none: true })
    none.viewer.take(message(1, config()))
    none.viewer.take(picture(2, 1))
    expect(none.said.at(-1)).toMatchObject({ kind: 'ended' })
  })
})
