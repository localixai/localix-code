/**
 * The one order of the system's Back: inside the top layer, the layer, from a chat to the list,
 * the history, and out of the app.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { backNow, endHere, offerInside, offerList, watchBack } from '../src/lib/back-steps.ts'

const kept = Object.getOwnPropertyDescriptor(globalThis, 'document')
let open: { readonly holds: unknown }[] = []
const undo: (() => void)[] = []

const layer = (one: { readonly holds: unknown }) => ({
  contains: (node: unknown) => node === one.holds,
})

beforeEach(() => {
  Object.defineProperty(globalThis, 'document', {
    value: { querySelectorAll: () => open.map(layer) },
    configurable: true,
    writable: true,
  })
})
afterEach(() => {
  open = []
  for (const run of undo.splice(0)) run()
  if (kept) Object.defineProperty(globalThis, 'document', kept)
  else Reflect.deleteProperty(globalThis, 'document')
})

const page = {} as Element
const nothing = () => undefined

test('a page goes back in its own history before its sheet shuts', () => {
  open = [{ holds: page }]
  const stop = offerInside(() => page, nothing)
  expect(backNow(true).kind).toBe('inside')
  stop()
  expect(backNow(true).kind).toBe('layer')
})

test('a menu over the page shuts first, and leaves the page where it is', () => {
  open = [{ holds: page }, { holds: null }]
  undo.push(offerInside(() => page, nothing))
  expect(backNow(true).kind).toBe('layer')
})

test('an open chat leads to the list, whatever the history holds', () => {
  undo.push(offerList(nothing))
  expect(backNow(false).kind).toBe('list')
  expect(backNow(true).kind).toBe('list')
})

test('the list reached by Back is where the app is left from', () => {
  undo.push(endHere())
  expect(backNow(true).kind).toBe('leave')
  open = [{ holds: null }]
  expect(backNow(true).kind).toBe('layer')
})

test('with nothing open the history is stepped back, then the app is left', () => {
  expect(backNow(true).kind).toBe('history')
  expect(backNow(false).kind).toBe('leave')
})

test('whoever watches hears each offer come and go', () => {
  let heard = 0
  undo.push(watchBack(() => (heard += 1)))
  offerList(nothing)()
  expect(heard).toBe(2)
})
