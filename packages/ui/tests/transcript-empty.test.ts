/** What a chat with no rows says: the earlier messages on their way, or the invitation to ask. */
import { describe, expect, test } from 'bun:test'

import { emptyFace } from '../src/session/transcript.tsx'

describe('a chat with nothing shown yet', () => {
  test('earlier messages on their way stand alone in the middle, with no invitation', () => {
    expect(emptyFace(0, 'loading', 'live', false)).toEqual({ alone: true, ask: false })
    expect(emptyFace(0, 'more', 'live', false)).toEqual({ alone: true, ask: false })
  })

  test('a chat with all its history and nothing said invites a first prompt', () => {
    expect(emptyFace(0, 'complete', 'live', false)).toEqual({ alone: false, ask: true })
  })

  test('a chat whose oldest part is kept no more waits for nothing', () => {
    expect(emptyFace(0, 'cut', 'live', false)).toEqual({ alone: false, ask: true })
  })

  test('rows above take the earlier-messages line back to the top, and a turn hides the invitation', () => {
    expect(emptyFace(3, 'more', 'live', false)).toEqual({ alone: false, ask: false })
    expect(emptyFace(0, 'complete', 'live', true)).toEqual({ alone: false, ask: false })
  })
})
