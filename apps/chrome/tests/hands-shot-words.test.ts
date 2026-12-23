/** What the agent reads when Chrome cannot take a tab's picture. */
import { describe, expect, test } from 'bun:test'

import { NO_FRAME, shotFailed } from '../src/hands/shot-words.ts'

describe('a picture Chrome could not take', () => {
  test('a covered or minimized window is said plainly, with what to do instead', () => {
    const said = shotFailed('Failed to capture tab: image readback failed').message
    expect(said).toContain('covered, minimized or off screen')
    expect(said).toContain('`interact` with `read`')
  })

  test('a picture with no frame in time reads as an undrawn window too', () => {
    expect(shotFailed(NO_FRAME).message).toContain('covered, minimized or off screen')
  })

  test('any other failure keeps Chrome’s own words', () => {
    expect(shotFailed('Tabs cannot be edited right now').message).toContain(
      'Tabs cannot be edited right now',
    )
  })
})
