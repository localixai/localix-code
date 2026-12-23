/**
 * The machine's browser keeps each caller's tools apart: a caller named again is given the same
 * tools (its tabs), another caller tools of its own, and past the bound the caller used longest
 * ago is let go, its tools disposed.
 */
import { describe, expect, test } from 'bun:test'

import { Callers } from '../src/machine/callers.ts'

function made() {
  const given: { caller: number | null; scope: string | null }[] = []
  const disposed: (number | null)[] = []
  const callers = new Callers((caller, scope) => {
    given.push({ caller, scope })
    return { tools: { caller, scope }, dispose: () => disposed.push(caller) }
  }, 2)
  return { callers, given, disposed }
}

describe('Callers', () => {
  test('a caller keeps its own tools, another has its own', () => {
    const { callers, given } = made()
    const first = callers.of(1)
    expect(callers.of(1)).toBe(first)
    expect(callers.of(2)).not.toBe(first)
    expect(given).toEqual([
      { caller: 1, scope: null },
      { caller: 2, scope: null },
    ])
  })

  test('one caller’s chats keep tools of their own, a chat the same tools each time', () => {
    const { callers, given } = made()
    const one = callers.of(1, 'chat-a')
    expect(callers.of(1, 'chat-a')).toBe(one)
    expect(callers.of(1, 'chat-b')).not.toBe(one)
    expect(callers.of(1)).not.toBe(one)
    expect(callers.of(2, 'chat-a')).not.toBe(one)
    expect(given).toEqual([
      { caller: 1, scope: 'chat-a' },
      { caller: 1, scope: 'chat-b' },
      { caller: 1, scope: null },
      { caller: 2, scope: 'chat-a' },
    ])
  })

  test('past the bound the caller used longest ago is let go', () => {
    const { callers, given, disposed } = made()
    callers.of(1)
    callers.of(2)
    callers.of(1)
    callers.of(3)
    expect(disposed).toEqual([2])
    callers.of(2)
    expect(given.map((one) => one.caller)).toEqual([1, 2, 3, 2])
  })

  test('all are let go when the connection ends', () => {
    const { callers, disposed } = made()
    callers.of(1)
    callers.of(null)
    callers.dispose()
    expect(disposed).toEqual([1, null])
  })
})
