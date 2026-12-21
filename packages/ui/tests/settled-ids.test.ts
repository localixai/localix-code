/** Which of a chat's rows rise in and which stand: an older page read in above never rises in. */
import { describe, expect, test } from 'bun:test'

import { settleIds } from '../src/session/settled-ids.ts'

const rows = (...ids: string[]) => ids.map((id) => ({ id }))

describe('which rows rise in', () => {
  test('an older page put above the rows a live chat shows stands, it does not rise in', () => {
    const settled = new Set(['c', 'd'])
    settleIds(settled, rows('a', 'b', 'c', 'd'), false)
    expect([...settled].toSorted()).toEqual(['a', 'b', 'c', 'd'])
  })

  test('a row the agent writes at the end rises in', () => {
    const settled = new Set(['a', 'b'])
    settleIds(settled, rows('a', 'b', 'c'), false)
    expect(settled.has('c')).toBe(false)
  })

  test('a page above and a new row below at once: only the new row rises in', () => {
    const settled = new Set(['c'])
    settleIds(settled, rows('a', 'b', 'c', 'd'), false)
    expect(settled.has('a') && settled.has('b')).toBe(true)
    expect(settled.has('d')).toBe(false)
  })

  test('a new chat with nothing settled lets its first rows rise in', () => {
    const settled = new Set<string>()
    settleIds(settled, rows('a', 'b'), false)
    expect(settled.size).toBe(0)
  })

  test('while history replays every row stands', () => {
    const settled = new Set<string>()
    settleIds(settled, rows('a', 'b'), true)
    expect(settled.size).toBe(2)
  })
})
