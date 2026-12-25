/**
 * Two fingers on a trackpad, read as one finger's drag: where a push begins, where the fingers left
 * it, and that the glide the system plays after it is nobody's.
 */
import { describe, expect, test } from 'bun:test'

import type { Step, Told } from '../src/lib/trackpad.ts'
import { Pushes, SILENCE_MS } from '../src/lib/trackpad.ts'

const FRAME = 16
/** A swipe as a Mac's trackpad gives it: the fingers' push, then the system's glide. */
const PUSH = [2, 9, 24, 38, 44, 41, 46]
const GLIDE = [40, 35, 31, 27, 24, 20, 17, 14, 12, 10, 8, 6, 5, 4, 3, 2, 1, 1]

/** What each of `sizes`, a frame apart from `from`, is to `pushes`. */
const through = (pushes: Pushes, sizes: readonly number[], told: Told = null, from = 0): Step[] =>
  sizes.map((dx, index) => pushes.read({ dx, dy: 0, at: from + index * FRAME }, told))

const count = (steps: readonly Step[], step: Step) => steps.filter((each) => each === step).length

describe('where nobody tells of the fingers', () => {
  test('a swipe and its glide are one push, over soon after the fingers leave', () => {
    const steps = through(new Pushes(), [...PUSH, ...GLIDE])
    expect(count(steps, 'begin')).toBe(1)
    expect(count(steps, 'end')).toBe(1)
    const end = steps.indexOf('end')
    expect(end).toBeGreaterThanOrEqual(PUSH.length)
    expect(end).toBeLessThan(PUSH.length + 6)
    expect(steps.slice(end + 1).every((step) => step === 'none')).toBe(true)
  })

  test('a second swipe over the first one’s glide is a push of its own', () => {
    const pushes = new Pushes()
    through(pushes, [...PUSH, ...GLIDE.slice(0, 12)])
    const again = through(pushes, PUSH.slice(1), null, (PUSH.length + 12) * FRAME)
    expect(count(again, 'begin')).toBe(1)
  })

  test('after a silence the next turn begins a push', () => {
    const pushes = new Pushes()
    through(pushes, PUSH)
    pushes.lift()
    expect(pushes.pushed).toBe(false)
    const at = PUSH.length * FRAME + SILENCE_MS + 1
    expect(pushes.read({ dx: 1, dy: 0, at }, null)).toBe('begin')
  })

  test('an uneven, slow drag stays one push', () => {
    const steps = through(new Pushes(), [3, 4, 3, 5, 4, 4, 3, 4, 5, 3, 4, 3, 3, 4])
    expect(steps[0]).toBe('begin')
    expect(count(steps, 'move')).toBe(steps.length - 1)
  })
})

describe('where the window tells of the fingers', () => {
  test('fingers that slow and hold still keep the push', () => {
    const pushes = new Pushes()
    expect(count(through(pushes, [40, 30, 20, 12, 8, 4, 2, 1], 'down'), 'end')).toBe(0)
    expect(pushes.read({ dx: 5, dy: 0, at: 5000 }, 'down')).toBe('move')
  })

  test('the glide after they lift is nobody’s, whatever its size', () => {
    const pushes = new Pushes()
    through(pushes, PUSH, 'down')
    pushes.lift()
    expect(through(pushes, [90, 80, 120, 60], 'up', 2000)).toEqual(['none', 'none', 'none', 'none'])
    expect(pushes.read({ dx: 2, dy: 0, at: 2100 }, 'down')).toBe('begin')
  })

  test('a lift the page hears of by a turn ends the push', () => {
    const pushes = new Pushes()
    through(pushes, PUSH, 'down')
    expect(pushes.read({ dx: 40, dy: 0, at: 200 }, 'up')).toBe('end')
  })
})
