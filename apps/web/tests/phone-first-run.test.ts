/**
 * What the phone app opens on: its own server when one is in place (no choice shown), the
 * install of one still being set up, a machine of the account, else the first screen, or after
 * Skip a new chat with no machine; a place chosen there opens the first screen on that place's
 * step once, and forgets the Skip.
 */
import { describe, expect, test } from 'bun:test'

import { firstRun, keepLater } from '../src/host/phone/first-run.ts'

function shelf() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  }
}

const installed = { id: 's1', installed: true }
const setting = { id: 's2', installed: false }

describe('what opens', () => {
  test("this phone's own server, when it is in place, with no choice", () => {
    expect(firstRun({ phone: [installed], account: 0, storage: shelf() })).toEqual({
      kind: 'machine',
    })
  })

  test('the install of a server still being set up', () => {
    expect(firstRun({ phone: [setting], account: 0, storage: shelf() })).toEqual({
      kind: 'install',
      id: 's2',
    })
  })

  test('a machine of the account, when this phone runs none', () => {
    expect(firstRun({ phone: [], account: 1, storage: shelf() })).toEqual({ kind: 'machine' })
  })

  test('the first screen, with nothing', () => {
    expect(firstRun({ phone: [], account: 0, storage: shelf() })).toEqual({ kind: 'first' })
  })
})

describe('Skip', () => {
  test('after Skip, the window with no machine, every time from then on', () => {
    const storage = shelf()
    keepLater(storage)
    expect(firstRun({ phone: [], account: 0, storage })).toEqual({ kind: 'none' })
    expect(firstRun({ phone: [], account: 0, storage })).toEqual({ kind: 'none' })
  })
})
