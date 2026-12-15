/**
 * The system's Back gesture followed while the finger is down: the sheet sinks and its veil
 * thins, the drawer slides toward its edge, each a share of its size as the gesture goes, and
 * nothing past the gesture's ends.
 */
import { expect, test } from 'bun:test'

import { GIVE, givenWay } from '../src/lib/back-follow.ts'

test('at rest nothing has moved and the veil is whole', () => {
  expect(givenWay('sheet', 0, 600)).toEqual({ transform: 'translate3d(0, 0px, 0)', veil: 1 })
  expect(givenWay('drawer', 0, 390)).toEqual({ transform: 'translate3d(0px, 0, 0)', veil: 1 })
})

test('the sheet sinks a fifth of its height at the end of the gesture', () => {
  expect(GIVE.sheet).toBe(0.2)
  expect(givenWay('sheet', 1, 600)).toEqual({ transform: 'translate3d(0, 120px, 0)', veil: 0.5 })
  expect(givenWay('sheet', 0.5, 600).transform).toBe('translate3d(0, 60px, 0)')
})

test('the drawer slides a quarter of its width toward its edge', () => {
  expect(givenWay('drawer', 1, 400).transform).toBe('translate3d(-100px, 0, 0)')
})

test('progress outside the gesture, or none at all, is held to its ends', () => {
  expect(givenWay('sheet', 2, 600).transform).toBe('translate3d(0, 120px, 0)')
  expect(givenWay('sheet', -1, 600).transform).toBe('translate3d(0, 0px, 0)')
  expect(givenWay('sheet', Number.NaN, 600).veil).toBe(1)
})
