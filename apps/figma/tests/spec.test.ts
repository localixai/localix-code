/**
 * What an agent asks to be drawn, read before the file is touched: the words of a stylesheet into
 * plain values, and each mistake said with the place it is at.
 */
import { expect, test } from 'bun:test'

import { changesOf, drawnOf, MOST_LAYERS } from '../src/design/spec.ts'

const drawn = (...layers: object[]) => drawnOf({ layers })
const said = (step: () => unknown): string => {
  try {
    step()
    return 'read'
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/** A frame with one layer in it, not read yet. */
const frame = (child: object) => () => drawn({ type: 'frame', children: [child] })

test('a frame with what it holds is read whole', () => {
  const [card] = drawn({
    type: 'frame',
    name: 'Card',
    layout: 'column',
    padding: [24, 16],
    width: 320,
    fill: '#fff',
    radius: 12,
    shadow: { y: 8, blur: 24, color: '#00000020' },
    children: [{ type: 'text', text: 'Hi', width: 'fill', weight: 600 }],
  })
  expect(card?.look).toEqual({
    name: 'Card',
    layout: 'column',
    padding: [24, 16, 24, 16],
    width: 320,
    fill: { r: 1, g: 1, b: 1, a: 1 },
    radius: [12, 12, 12, 12],
    shadow: { x: 0, y: 8, blur: 24, spread: 0, colour: { r: 0, g: 0, b: 0, a: 32 / 255 } },
  })
  expect(card?.children[0]?.look).toEqual({ text: 'Hi', width: 'fill', weight: 600 })
})

test('layers given as JSON text are read as layers', () => {
  expect(drawnOf({ layers: '[{"type":"ellipse","fill":"none"}]' })[0]?.look.fill).toBeNull()
  expect(said(() => drawnOf({ layers: '[{' }))).toStartWith('layers: it is no JSON')
})

test('each mistake says where it is and what is wanted', () => {
  const at = 'layers[0].children[0]'
  expect(said(frame({ type: 'text' }))).toBe(`${at}.text: text is needed`)
  expect(said(frame({ type: 'star' }))).toStartWith(`${at}.type: one of frame, text`)
  expect(said(frame({ type: 'ellipse', fill: 'red' }))).toBe(
    `${at}.fill: a colour is written #rrggbb or #rrggbbaa, or none`,
  )
  expect(said(frame({ type: 'ellipse', width: '50%' }))).toBe(
    `${at}.width: a number, "fill" or "hug" is needed`,
  )
  expect(said(frame({ type: 'ellipse', borderRadius: 4 }))).toStartWith(
    `${at}: borderRadius is nothing that can be set`,
  )
  expect(said(frame({ type: 'text', text: 'x', children: [{ type: 'ellipse' }] }))).toBe(
    `${at}.children: only a frame holds layers`,
  )
  expect(said(() => drawnOf({}))).toBe('layers: a list with something in it is needed')
})

test('one call draws only so many', () => {
  const many = Array.from({ length: MOST_LAYERS + 1 }, () => ({ type: 'ellipse' }))
  expect(said(() => drawn(...many))).toContain(`one call draws ${MOST_LAYERS} layers`)
})

test('a change names its layer, where it goes and only what is different', () => {
  const changes = [
    { layer: '1:2', fill: '#000' },
    { layer: '1:3', remove: true },
    { layer: '1:4', into: '1:2', index: 0 },
  ]
  const still = { remove: false, into: null, index: null, look: {} }
  expect(changesOf({ changes })).toEqual([
    { ...still, id: '1:2', look: { fill: { r: 0, g: 0, b: 0, a: 1 } } },
    { ...still, id: '1:3', remove: true },
    { ...still, id: '1:4', into: '1:2', index: 0 },
  ])
  expect(said(() => changesOf({ changes: [{ fill: '#000' }] }))).toBe(
    'changes[0].layer: text is needed',
  )
})
