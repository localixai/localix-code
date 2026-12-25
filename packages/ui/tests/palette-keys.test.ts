/**
 * The palette's own keys and where its frame stands: ⌥← ⌥→ move along the scopes, Escape clears and
 * then closes, the rest is the list's; the open frame lies on the title bar's field, at least 480
 * wide, centred on it and inside the page.
 */
import { describe, expect, test } from 'bun:test'

import { overPlace } from '../src/controls/over-place.ts'
import type { PalettePress } from '../src/palette/palette-keys.ts'
import { paletteKeyOf, stepScope } from '../src/palette/palette-keys.ts'

const press = (key: string, held: Partial<Omit<PalettePress, 'key'>> = {}): PalettePress => ({
  key,
  altKey: false,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  isComposing: false,
  ...held,
})

describe('the palette’s keys', () => {
  test('⌥→ and ⌥← move along the scopes; a bare arrow is the field’s', () => {
    expect(paletteKeyOf(press('ArrowRight', { altKey: true }), false)).toBe('next-scope')
    expect(paletteKeyOf(press('ArrowLeft', { altKey: true }), true)).toBe('last-scope')
    expect(paletteKeyOf(press('ArrowRight'), true)).toBeNull()
    expect(paletteKeyOf(press('ArrowLeft', { altKey: true, shiftKey: true }), true)).toBeNull()
  })

  test('Escape clears what is typed, and on an empty field closes', () => {
    expect(paletteKeyOf(press('Escape'), true)).toBe('clear')
    expect(paletteKeyOf(press('Escape'), false)).toBe('close')
  })

  test('the list keeps ↑ ↓ and ↵, and a key mid-composition is the input method’s', () => {
    expect(paletteKeyOf(press('ArrowDown'), true)).toBeNull()
    expect(paletteKeyOf(press('Enter'), true)).toBeNull()
    expect(paletteKeyOf(press('Escape', { isComposing: true }), true)).toBeNull()
  })

  test('the scopes wrap at either end', () => {
    const scopes = ['All', 'Sessions', 'Files'] as const
    expect(stepScope(scopes, 'Files', 1)).toBe('All')
    expect(stepScope(scopes, 'All', -1)).toBe('Files')
    expect(stepScope(scopes, 'All', 1)).toBe('Sessions')
  })
})

/** The title bar's field: 28 high, 5 from the top. */
const box = (left: number, width: number) => ({ left, top: 5, width, height: 28 })

describe('the open frame over the title bar’s field', () => {
  test('it lies on the field, grown to 480 and centred where the field was', () => {
    expect(overPlace(box(576, 288), 480, 1440)).toEqual({
      position: 'fixed',
      top: 5,
      left: 480,
      width: 480,
      '--lx-over-height': '28px',
    })
  })

  test('a field wider than 480 keeps its width', () => {
    expect(overPlace(box(400, 600), 480, 1440)).toMatchObject({ left: 400, width: 600 })
  })

  test('a narrow page keeps it inside, 8 px from each edge', () => {
    expect(overPlace(box(192, 44), 480, 390)).toMatchObject({ left: 8, width: 374 })
    expect(overPlace(box(900, 28), 480, 1000)).toMatchObject({ left: 512, width: 480 })
  })
})
