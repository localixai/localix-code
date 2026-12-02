/**
 * Where the chat view goes: moved and revealed on the first run, moved quietly when the setting
 * changed, left alone on a later start with the setting as it was (the person's own layout), and
 * left where it is (but remembered, so no start retries) in an editor without the container.
 */
import { describe, expect, test } from 'bun:test'

import { asLocation, CONTAINER_OF, placementPlan } from '../src/placement/placement-plan.ts'

describe('placement plan', () => {
  test('the first run moves to the setting and reveals it', () => {
    expect(placementPlan({ setting: 'right', placedAt: null, available: true })).toEqual({
      moveTo: CONTAINER_OF.right,
      reveal: true,
      remember: 'right',
    })
  })

  test('a changed setting moves without revealing', () => {
    expect(placementPlan({ setting: 'panel', placedAt: 'right', available: true })).toEqual({
      moveTo: 'workbench.view.extension.localix-panel',
      reveal: false,
      remember: 'panel',
    })
  })

  test('an unchanged setting leaves the view where the person keeps it', () => {
    expect(placementPlan({ setting: 'right', placedAt: 'right', available: true })).toEqual({
      moveTo: null,
      reveal: false,
      remember: null,
    })
  })

  test('a missing container leaves it, but is remembered', () => {
    expect(placementPlan({ setting: 'right', placedAt: null, available: false })).toEqual({
      moveTo: null,
      reveal: true,
      remember: 'right',
    })
    expect(
      placementPlan({ setting: 'right', placedAt: 'right', available: false }).remember,
    ).toBeNull()
  })

  test('left is our activity bar container; anything unknown reads as right', () => {
    expect(CONTAINER_OF.left).toBe('workbench.view.extension.localix')
    expect(asLocation('panel')).toBe('panel')
    expect(asLocation('top')).toBe('right')
    expect(asLocation(undefined)).toBe('right')
  })
})
