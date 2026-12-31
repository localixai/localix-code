/**
 * A page and its frames of other sites told as one: each frame's outline under its own line, its
 * refs carrying the frame, and the epoch all of theirs, so that a ref finds its own document.
 */
import { describe, expect, test } from 'bun:test'

import type { ActOp, Control } from '../src/control.ts'
import { named } from '../src/controls.ts'
import { hasFrames, joined, placed } from '../src/frames.ts'

const page = (outline: string, epoch: string, ref = 'e1') => ({
  url: 'https://shop.test/',
  title: 'Shop',
  outline,
  epoch,
  elements: [{ ref, role: 'textbox', name: 'Card number' }],
})

const top = page('- main\n  - iframe "Card details" [frame=1]\n  - button "Pay" [ref=e1]', '10')

describe('joined', () => {
  test('a frame read stands under its line, its refs its own', () => {
    const whole = joined(top, [
      { id: 15, place: 1, page: page('- textbox "Card number" [ref=e1]', '20') },
    ])
    expect(whole.outline).toBe(
      [
        '- main',
        '  - iframe "Card details"',
        '    - textbox "Card number" [ref=f15e1]',
        '  - button "Pay" [ref=e1]',
      ].join('\n'),
    )
    expect(whole.elements.map((one) => one.ref)).toEqual(['e1', 'f15e1'])
    expect(whole.epoch).toBe('10;f15=20')
  })

  test('one nobody read is said to be another site’s', () => {
    expect(hasFrames(top.outline)).toBe(true)
    const whole = joined(top, [])
    expect(whole.outline).toContain('- iframe "Card details" (another site\'s, not read)')
    expect(hasFrames(whole.outline)).toBe(false)
  })

  test('a long one is cut at a line, so that it does not crowd out the page', () => {
    const long = Array.from({ length: 200 }, (_, n) => `- link "Advert ${n}" [ref=e${n}]`).join(
      '\n',
    )
    const whole = joined(top, [{ id: 7, place: 1, page: page(long, '20') }])
    expect(whole.outline.length).toBeLessThan(5000)
    expect(whole.outline).toContain('    … (cut here)\n  - button "Pay"')
  })
})

describe('a name both the page and a frame of another site have', () => {
  const CARD = 'Card number'
  const field = (more: Partial<Control> = {}): Control => ({
    ref: 'e1',
    role: 'textbox',
    name: CARD,
    ...more,
  })
  /** What `named` finds on a page of `own` controls with a frame (15, 16…) for each of `frames`. */
  const found = (own: readonly Control[], frames: readonly Control[][], op: ActOp = 'type') => {
    const whole = joined(
      { ...top, elements: own },
      frames.map((elements, n) => ({
        id: 15 + n,
        place: 1 + n,
        page: { ...top, elements },
      })),
    )
    return named(whole.elements, CARD, op)
  }

  test("a dialog in the frame does not cover the page's own control", () => {
    expect(found([field()], [[field({ dialog: true })]])).toEqual({ ref: 'e1' })
  })

  test("the page's own is meant, loosely named or far down it though it is", () => {
    expect(found([field({ name: 'Card number *' })], [[field()]])).toEqual({ ref: 'e1' })
    expect(found([field({ away: true })], [[field()]])).toEqual({ ref: 'e1' })
    expect(found([field({ role: 'button' })], [[field({ role: 'button' })]], 'click')).toEqual({
      ref: 'e1',
    })
  })

  test("the page's words or a control the act does not fit leave it to the frame", () => {
    expect(found([field({ role: 'text' })], [[field()]])).toEqual({ ref: 'f15e1' })
    expect(found([field({ role: 'button' })], [[field()]])).toEqual({ ref: 'f15e1' })
  })

  test('the one frame that has it is meant; of two, neither', () => {
    expect(found([], [[field()]])).toEqual({ ref: 'f15e1' })
    expect(found([], [[field()], [field({ name: 'Email' })]])).toEqual({ ref: 'f15e1' })
    expect(found([], [[field()], [field({ dialog: true })]])).toEqual({
      why: '2 controls are named "Card number": f15e1, f16e1: name one by its ref',
    })
  })

  test("under the page's own dialog a frame's control is reached by its ref alone", () => {
    const close = field({ ref: 'e2', role: 'button', name: 'Close', dialog: true })
    expect(found([close], [[field({ dialog: true })]])).toEqual({
      why: 'no control is named "Card number"; the closest: "Card number" [f15e1]',
      none: true,
    })
  })
})

describe('placed', () => {
  test("a ref is its own frame's, with that frame's part of the epoch", () => {
    expect(placed({ ref: 'f15e3', epoch: '10;f15=20;f2=30' })).toEqual({
      frame: 15,
      ref: 'e3',
      epoch: '20',
    })
    expect(placed({ ref: 'e3', epoch: '10;f15=20' })).toEqual({ frame: 0, ref: 'e3', epoch: '10' })
    expect(placed({ ref: 'at 1,2', epoch: '10' })).toEqual({ frame: 0, ref: 'at 1,2', epoch: '10' })
  })

  test('a frame the snapshot did not have has no epoch, so its ref is stale', () => {
    expect(placed({ ref: 'f9e3', epoch: '10' }).epoch).toBe('')
  })
})
