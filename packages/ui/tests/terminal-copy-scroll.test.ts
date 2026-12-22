/**
 * Terminal selection, unwrapped copy, clipboard chords, scroll bounds clamping, and touch inertial
 * fling physics (`terminal-copy.ts`, `terminal-keys.ts`, `terminal-wheel.ts`, `terminal-pad.ts`).
 */
import { describe, expect, test } from 'bun:test'

import type { KeyboardEvent } from 'react'

import {
  charCount,
  charsOf,
  handleClipboardShortcut,
  keyOf,
} from '../src/controls/terminal-keys.ts'
import { joinSelectedRows } from '../src/terminals/terminal-copy.ts'
import {
  flingStep,
  initialTerminalBox,
  isSizeMismatch,
  measureFittedSize,
} from '../src/terminals/terminal-pad.ts'
import { scrollClamped } from '../src/terminals/terminal-scroll-math.ts'

describe('terminal text copy joins wrapped lines cleanly', () => {
  test('concatenates wrapped rows without artificial line breaks and trims non-wrapped rows', () => {
    const rows = [
      { y: 0, text: 'https://example.com/very-long-path/' },
      { y: 1, text: 'continued-segment   ' },
      { y: 2, text: 'next line   ' },
    ]
    expect(joinSelectedRows(rows, [true, false, false])).toBe(
      'https://example.com/very-long-path/continued-segment\nnext line',
    )
  })

  test('preserves trailing spaces inside a wrapped row before its continuation', () => {
    const rows = [
      { y: 0, text: 'echo hello ' },
      { y: 1, text: 'world  ' },
    ]
    expect(joinSelectedRows(rows, [true, false])).toBe('echo hello world')
  })
})

type Mods = Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>>

const keyEvent = (key: string, code: string, mods: Mods) =>
  ({
    key,
    code,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    nativeEvent: { isComposing: false },
    preventDefault: () => undefined,
    ...mods,
  }) as unknown as KeyboardEvent

const macMetaEvent = (key: string, code: string) => keyEvent(key, code, { metaKey: true })

describe('terminal clipboard chords and fast ASCII char counting', () => {
  test('Ctrl+Shift+C and V copy and paste; Ctrl+C is the program’s, ⌘C and ⌘V the system’s', () => {
    const did: string[] = []
    const hands = {
      selected: false,
      copy: () => (did.push('copy'), 'text'),
      paste: () => void did.push('paste'),
    }
    const both = { ctrlKey: true, shiftKey: true }
    const copies = keyEvent('C', 'KeyC', both)
    const pastes = keyEvent('V', 'KeyV', both)
    expect([copies, pastes].map((event) => handleClipboardShortcut(event, hands))).toEqual([
      true,
      true,
    ])
    expect(did).toEqual(['copy', 'paste'])
    const others = [
      keyEvent('c', 'KeyC', { ctrlKey: true }),
      keyEvent('c', 'KeyC', { metaKey: true }),
      keyEvent('v', 'KeyV', { metaKey: true }),
      keyEvent('C', 'KeyC', { ...both, altKey: true }),
      keyEvent('X', 'KeyX', both),
    ]
    expect(others.some((event) => handleClipboardShortcut(event, hands))).toBe(false)
    expect(did).toEqual(['copy', 'paste'])
    // What the page keeps is never typed into the program.
    const typed = [copies, pastes, ...others].map((event) => keyOf(event)?.type ?? null)
    expect(typed).toEqual([null, null, 'key', null, null, 'key', 'key'])
  })

  test('maps macOS Cmd+Backspace and Cmd+Left/Right to Ctrl+U / Ctrl+A / Ctrl+E', () => {
    const prev = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'MacIntel', userAgent: 'Macintosh' },
    })
    try {
      expect(keyOf(macMetaEvent('Backspace', 'Backspace'))).toEqual({
        type: 'key',
        code: 'KeyU',
        text: null,
        mods: { shift: false, ctrl: true, alt: false, meta: false },
        optionMeta: false,
      })
      expect(keyOf(macMetaEvent('ArrowLeft', 'ArrowLeft'))).toEqual({
        type: 'key',
        code: 'KeyA',
        text: null,
        mods: { shift: false, ctrl: true, alt: false, meta: false },
        optionMeta: false,
      })
      expect(keyOf(macMetaEvent('ArrowRight', 'ArrowRight'))).toEqual({
        type: 'key',
        code: 'KeyE',
        text: null,
        mods: { shift: false, ctrl: true, alt: false, meta: false },
        optionMeta: false,
      })
    } finally {
      if (prev) Object.defineProperty(globalThis, 'navigator', prev)
      else Reflect.deleteProperty(globalThis, 'navigator')
    }
  })

  test('counts plain ASCII and multi-codepoint graphemes accurately', () => {
    expect(charCount('git status')).toBe(10)
    expect(charsOf('git')).toEqual(['g', 'i', 't'])
    expect(charCount('a👨‍👩‍👧b')).toBe(3)
    expect(charsOf('a👨‍👩‍👧b')).toEqual(['a', '👨‍👩‍👧', 'b'])
  })
})

describe('scroll bounds clamping and inertial fling', () => {
  test('clamps downward scrolls at bottom and upward scrolls at top of history', () => {
    const atBottom = { back: 0, history: 100, rows: 24 }
    expect(scrollClamped(3, atBottom)).toBe(true)
    expect(scrollClamped(-3, atBottom)).toBe(false)

    const atTop = { back: 76, history: 100, rows: 24 }
    expect(scrollClamped(-1, atTop)).toBe(true)
    expect(scrollClamped(1, atTop)).toBe(false)

    const noHistory = { back: 0, history: 24, rows: 24 }
    expect(scrollClamped(-2, noHistory)).toBe(true)
    expect(scrollClamped(2, noHistory)).toBe(true)
  })

  test('decays velocity smoothly and accumulates sub-row pixels into whole rows', () => {
    const first = flingStep(1.2, 16, 0, 17)
    expect(first.rows).toBe(1)
    expect(first.velocity).toBeGreaterThan(0)
    expect(first.velocity).toBeLessThan(1.2)
    // Negative fling moves upward smoothly.
    const up = flingStep(-2.0, 16, 0, 17)
    expect(up.rows).toBeLessThan(0)
    expect(up.velocity).toBeGreaterThan(-2.0)
  })
})

describe('mobile sizing, shrink-spiral prevention, and dual-viewer mismatch', () => {
  test('uses viewport dimensions for phones and never returns 1x1 when a sheet opens at 0x0', () => {
    const phone = initialTerminalBox(null, { width: 390, height: 844 })
    expect(phone).toEqual({ width: 358, height: 480 })
    const opening = initialTerminalBox({ width: 0, height: 0 }, { width: 390, height: 844 })
    expect(opening).toEqual({ width: 358, height: 480 })
    const desktop = initialTerminalBox({ width: 960, height: 600 }, { width: 1440, height: 900 })
    expect(desktop).toEqual({ width: 960, height: 600 })
  })

  test('detects meaningful desktop-vs-phone size divergence without jitter false positives', () => {
    expect(isSizeMismatch({ cols: 120, rows: 36 }, { cols: 42, rows: 26 })).toBe(true)
    expect(isSizeMismatch({ cols: 44, rows: 27 }, { cols: 42, rows: 26 })).toBe(false)
    expect(isSizeMismatch({ cols: 42, rows: 26 }, null)).toBe(false)
  })

  test('measureFittedSize reads the unscaled outer font probe instead of a shrunk screen', () => {
    const styleProps = new Map<string, string>()
    const outerHost = {
      style: { setProperty: (name: string, val: string) => styleProps.set(name, val) },
    }
    const fontProbe = {
      parentElement: outerHost,
      getBoundingClientRect: () => ({ width: 84, height: 18.2 }),
    }
    const container = {
      getBoundingClientRect: () => ({ width: 358, height: 500 }),
      querySelector: (selector: string) =>
        selector === '.lx-term-font-measure' ? fontProbe : null,
    } as unknown as HTMLElement

    // Even if a desktop terminal of 120 cols shrunk <pre> to 5px, the unscaled 14px probe yields ~42 cols.
    expect(measureFittedSize(container, 14)).toEqual({ cols: 42, rows: 27 })
    expect(styleProps.get('--lx-term-cell')).toBe('0.6')
  })
})
