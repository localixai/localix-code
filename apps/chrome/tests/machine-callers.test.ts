/**
 * The machine's browser keeps each caller's tools apart: a caller named again is given the same
 * tools (its tabs), another caller tools of its own, and past the bound the caller used longest
 * ago is let go, its tools disposed.
 */
import { describe, expect, test } from 'bun:test'

import { Callers } from '../src/machine/callers.ts'

function made() {
  const given: (number | null)[] = []
  const disposed: (number | null)[] = []
  const callers = new Callers((caller) => {
    given.push(caller)
    return { tools: { caller }, dispose: () => disposed.push(caller) }
  }, 2)
  return { callers, given, disposed }
}

describe('Callers', () => {
  test('a caller keeps its own tools, another has its own', () => {
    const { callers, given } = made()
    const first = callers.of(1)
    expect(callers.of(1)).toBe(first)
    expect(callers.of(2)).not.toBe(first)
    expect(given).toEqual([1, 2])
  })

  test('past the bound the caller used longest ago is let go', () => {
    const { callers, given, disposed } = made()
    callers.of(1)
    callers.of(2)
    callers.of(1)
    callers.of(3)
    expect(disposed).toEqual([2])
    callers.of(2)
    expect(given).toEqual([1, 2, 3, 2])
  })

  test('all are let go when the connection ends', () => {
    const { callers, disposed } = made()
    callers.of(1)
    callers.of(null)
    callers.dispose()
    expect(disposed).toEqual([1, null])
  })
})
