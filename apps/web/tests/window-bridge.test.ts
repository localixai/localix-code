/**
 * The window's bridge on Android is an injected object whose methods work only when called on it:
 * a touch played through it reaches it as a method call, and without a bridge it says it could not.
 */
import { afterEach, expect, test } from 'bun:test'

import {
  edgesOf,
  hexOf,
  windowFeel,
  windowLight,
  windowTakeBack,
} from '../src/host/platform/window-bridge.ts'

const held = globalThis as unknown as { LocalixWindow?: unknown }

afterEach(() => {
  delete held.LocalixWindow
})

test('a touch is played as a call on the bridge itself', () => {
  const played: string[] = []
  const bridge = {
    feel(this: unknown, touch: string) {
      if (this !== bridge) throw new Error("can't be invoked on a non-injected object")
      played.push(touch)
    },
  }
  held.LocalixWindow = bridge
  expect(windowFeel('choice')).toBe(true)
  expect(played).toEqual(['choice'])
})

test('without a bridge the touch is not played there', () => {
  expect(windowFeel('choice')).toBe(false)
})

test('the edges’ strips read from the window’s JSON, and nothing else does', () => {
  expect(edgesOf('{"left":24.5,"right":30}')).toEqual({ left: 24.5, right: 30 })
  expect(edgesOf('{"left":24}')).toBeNull()
  expect(edgesOf('not json')).toBeNull()
  expect(edgesOf(null)).toBeNull()
})

test('Back is taken through the bridge itself, and only where it has the call', () => {
  let taken = 0
  const bridge = {
    takeBack(this: unknown) {
      if (this !== bridge) throw new Error("can't be invoked on a non-injected object")
      taken += 1
    },
  }
  expect(windowTakeBack()).toBe(false)
  held.LocalixWindow = bridge
  expect(windowTakeBack()).toBe(true)
  expect(taken).toBe(1)
})

test('the page’s ground reaches the window as #rrggbb; a see-through one does not', () => {
  expect(hexOf('rgb(0, 0, 0)')).toBe('#000000')
  expect(hexOf('rgb(247, 247, 247)')).toBe('#f7f7f7')
  expect(hexOf('rgba(7, 7, 7, 1)')).toBe('#070707')
  expect(hexOf('rgba(0, 0, 0, 0)')).toBeNull()
  expect(hexOf('oklch(0.1 0 0)')).toBeNull()
})

test('windowLight tells setGround before setLight so the shell repaints the new ground first', () => {
  const calls: string[] = []
  const bridge = {
    setGround(this: unknown, hex: string) {
      if (this !== bridge) throw new Error("can't be invoked on a non-injected object")
      calls.push(`ground:${hex}`)
    },
    setLight(this: unknown, light: boolean) {
      if (this !== bridge) throw new Error("can't be invoked on a non-injected object")
      calls.push(`light:${String(light)}`)
    },
  }
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const prevComputed = Object.getOwnPropertyDescriptor(globalThis, 'getComputedStyle')
  Object.assign(globalThis, {
    document: { body: {} },
    getComputedStyle: () => ({ backgroundColor: 'rgb(247, 247, 247)' }),
  })
  held.LocalixWindow = bridge
  try {
    windowLight(true)
    expect(calls).toEqual(['ground:#f7f7f7', 'light:true'])
  } finally {
    if (prevDoc === undefined) Reflect.deleteProperty(globalThis, 'document')
    else Object.defineProperty(globalThis, 'document', prevDoc)
    if (prevComputed === undefined) Reflect.deleteProperty(globalThis, 'getComputedStyle')
    else Object.defineProperty(globalThis, 'getComputedStyle', prevComputed)
  }
})
