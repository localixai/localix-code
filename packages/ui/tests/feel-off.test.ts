/**
 * The hand's touches turned off in Settings: nothing is played until they are on again.
 */
import { afterAll, expect, test } from 'bun:test'

import { feelTouch, setTouchPlayer } from '../src/lib/feel.ts'
import { setPreference } from '../src/lib/preferences.ts'

afterAll(() => setPreference('haptics', true))

test('touches turned off are not played, and play again once on', () => {
  const played: string[] = []
  setTouchPlayer((touch) => played.push(touch))
  setPreference('haptics', false)
  feelTouch('send')
  expect(played).toEqual([])
  setPreference('haptics', true)
  feelTouch('send')
  expect(played).toEqual(['send'])
})
