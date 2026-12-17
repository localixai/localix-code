/**
 * Terminal selection, unwrapped copy, clipboard chords, scroll bounds clamping, and touch inertial
 * fling physics (`terminal-copy.ts`, `terminal-keys.ts`, `terminal-wheel.ts`, `terminal-pad.ts`).
 */
import { describe, expect, test } from 'bun:test'

import { charCount, charsOf, isCopyChord, isPasteChord } from '../src/controls/terminal-keys.ts'
import { joinSelectedRows } from '../src/terminals/terminal-copy.ts'
import { flingStep } from '../src/terminals/terminal-pad.ts'
import { scrollClamped } from '../src/terminals/terminal-wheel.ts'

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

const chord = (
  code: string,
  mods: Partial<Record<'meta' | 'ctrl' | 'alt' | 'shift', boolean>>,
) => ({
  code,
  meta: false,
  ctrl: false,
  alt: false,
  shift: false,
  ...mods,
})

describe('terminal clipboard chords and fast ASCII char counting', () => {
  test('recognizes Cmd+C/V on Mac and Ctrl+Shift+C/V everywhere without hijacking Ctrl+C', () => {
    expect(isCopyChord(chord('KeyC', { meta: true }), true)).toBe(true)
    expect(isCopyChord(chord('KeyC', { ctrl: true, shift: true }), true)).toBe(true)
    expect(isCopyChord(chord('KeyC', { ctrl: true, shift: true }), false)).toBe(true)
    expect(isCopyChord(chord('KeyC', { ctrl: true }), true)).toBe(false)
    expect(isCopyChord(chord('KeyC', { ctrl: true }), false)).toBe(false)
    expect(isPasteChord(chord('KeyV', { meta: true }), true)).toBe(true)
    expect(isPasteChord(chord('KeyV', { ctrl: true, shift: true }), false)).toBe(true)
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
