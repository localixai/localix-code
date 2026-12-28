/**
 * The page under a phone's on-screen keyboard: Safari lays the keyboard over the page and moves
 * the page up under it, and the host puts the page back in what is left of the screen.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { Window } from 'happy-dom'

import { watchResume } from '../src/host/platform/tauri-ground.ts'

const SCREEN = 714
const NAMES = ['window', 'document', 'matchMedia', 'requestAnimationFrame', 'Event'] as const
const before = NAMES.map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
)

let page: Window
let viewport: EventTarget & { height: number; offsetTop: number; scale: number }
let put: number

/** Safari's own numbers as it moves the page by `top`: the window's height loses the move too. */
function safari(height: number, top: number, scale = 1): void {
  Object.assign(viewport, { height, offsetTop: top, scale })
  Object.defineProperty(page, 'innerHeight', { value: SCREEN - top, configurable: true })
  Object.defineProperty(page, 'scrollY', { value: top, configurable: true })
}

beforeEach(() => {
  page = new Window()
  put = 0
  viewport = Object.assign(new EventTarget(), { height: SCREEN, offsetTop: 0, scale: 1 })
  const root = page.document.documentElement
  Object.defineProperty(root, 'clientHeight', { value: SCREEN })
  Object.defineProperty(page, 'visualViewport', { value: viewport })
  Object.defineProperty(page, 'scrollTo', {
    value: () => {
      put += 1
      safari(viewport.height, 0)
    },
  })
  const own = {
    window: page,
    document: page.document,
    matchMedia: () => ({ matches: true }),
    requestAnimationFrame: () => 0,
    Event,
  }
  for (const name of NAMES)
    Object.defineProperty(globalThis, name, {
      value: own[name],
      configurable: true,
      writable: true,
    })
  safari(SCREEN, 0)
  watchResume()
})

afterEach(() => {
  for (const [name, was] of before) {
    if (was) Object.defineProperty(globalThis, name, was)
    else Reflect.deleteProperty(globalThis, name)
  }
})

describe('the page as the keyboard comes', () => {
  test('moved up by all of the keyboard, is put back over it', () => {
    safari(377, 337)
    viewport.dispatchEvent(new Event('resize'))
    const root = page.document.documentElement
    expect(root.style.getPropertyValue('--keyboard-height')).toBe('337px')
    expect(root.hasAttribute('data-keyboard')).toBe(true)
    expect(put).toBe(1)
  })

  test('moved with the keyboard already up, by a finger or by Safari, is put back', () => {
    safari(377, 0)
    viewport.dispatchEvent(new Event('resize'))
    expect(put).toBe(0)
    safari(377, 200)
    viewport.dispatchEvent(new Event('scroll'))
    expect(put).toBe(1)
  })

  test('zoomed by two fingers, stays where the person moved it', () => {
    safari(SCREEN / 2, 120, 2)
    viewport.dispatchEvent(new Event('scroll'))
    const root = page.document.documentElement
    expect(put).toBe(0)
    expect(root.style.getPropertyValue('--viewport-height')).toBe(`${SCREEN}px`)
    expect(root.hasAttribute('data-keyboard')).toBe(false)
  })
})
