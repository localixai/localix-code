/**
 * What an action changed on a page, told against the outline the agent last read whole: a change
 * after the kept line above it, `…` between changes apart, nothing said twice, and the whole page
 * again when much changed.
 */
import { describe, expect, test } from 'bun:test'

import { changes, Seen, UNCHANGED } from '../src/changes.ts'

const HEAD = '### Page changes since you last read it whole (untrusted content)\n'
const page = (lines: readonly string[]): string => lines.join('\n')

describe('changes', () => {
  test('a page that moved a little reads as its changes after the line above', () => {
    const before = page([
      'Shop — https://x/',
      '- heading "Cart"',
      '- text "0 items"',
      '- button "Buy"',
    ])
    const after = page([
      'Shop — https://x/',
      '- heading "Cart"',
      '- text "1 item"',
      '- button "Buy"',
    ])
    expect(changes(before, after)).toBe(
      `${HEAD}  - heading "Cart"\n- - text "0 items"\n+ - text "1 item"`,
    )
    expect(changes(after, after)).toBe(`${HEAD}(none: it is as you read it)`)
  })

  test('of several equal lines the one that changed is told by its place', () => {
    const before = page(['- text "Score"', '- text "0"', '- text "Moves"', '- text "0"'])
    const after = page(['- text "Score"', '- text "16"', '- text "Moves"', '- text "0"'])
    expect(changes(before, after)).toBe(`${HEAD}  - text "Score"\n- - text "0"\n+ - text "16"`)
  })

  test('changes apart have a mark between them', () => {
    const lines = Array.from({ length: 12 }, (_, at) => `- text "line ${at} of a long page"`)
    const after = [...lines]
    after[1] = '- text "first changed"'
    after[9] = '- text "second changed"'
    const told = changes(page(lines), page(after)) ?? ''
    expect(told).toContain('\n  …\n')
    expect(told.split('\n').filter((line) => line.startsWith('+ '))).toHaveLength(2)
  })

  test('a page that changed much is read whole', () => {
    const before = page(Array.from({ length: 40 }, (_, at) => `- text "old ${at}"`))
    const after = page(Array.from({ length: 40 }, (_, at) => `- text "new ${at}"`))
    expect(changes(before, after)).toBeNull()
  })
})

describe('Seen', () => {
  test('a call that moved nothing says so, and changes stay told against the whole read', () => {
    const one = page([
      '- heading "Cart"',
      '- text "0 items"',
      '- button "Buy now"',
      '- link "Help"',
    ])
    const two = page(['- heading "Cart"', '- text "1 item"', '- button "Buy now"', '- link "Help"'])
    const read = Seen.read(one)
    expect(read.after(one).said).toBe(UNCHANGED)
    const moved = read.after(two)
    expect(moved.said).toBe(`${HEAD}  - heading "Cart"\n- - text "0 items"\n+ - text "1 item"`)
    expect(moved.seen.after(two).said).toBe(UNCHANGED)
    expect(moved.seen.after(one).said).toBe(`${HEAD}(none: it is as you read it)`)
  })
})
