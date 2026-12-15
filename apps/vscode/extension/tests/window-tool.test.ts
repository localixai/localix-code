/**
 * VS Code's `window` tool, its pure half: tab keys stay with what they name, what an agent types
 * reaches a terminal with Enter for each line break, and a wait ends on the text or on its
 * timeout. The window's tool first among the editor's is the runtime's (`withWindow`).
 */
import { describe, expect, test } from 'bun:test'

import { typed, waitOf } from '@localix-code/runtime'

import { Keys, waitFor } from '../src/mcp/window-parts.ts'

describe('the window tool in VS Code', () => {
  test('a key stays with its thing, and a new thing never takes a gone one', () => {
    const keys = new Keys<string>('t')
    expect([keys.of('a'), keys.of('b'), keys.of('a')]).toEqual(['t1', 't2', 't1'])
    keys.keep(['b'])
    expect(keys.find('t1', ['b'])).toBeNull()
    expect(keys.of('c')).toBe('t3')
    expect(keys.find('t2', ['b', 'c'])).toBe('b')
  })

  test('a line break is Enter, and a wait is what was asked within its limit', () => {
    expect(typed('ls\nnpm test\r\n')).toBe('ls\rnpm test\r')
    expect(waitOf({})).toBe(1500)
    expect(waitOf({ yield_ms: 50 })).toBe(1500)
    expect(waitOf({ yield_ms: 4000 })).toBe(4000)
    expect(waitOf({ yield_ms: 90_000 })).toBe(30_000)
  })

  test('a wait ends as the text shows, or when its time is up', async () => {
    let text = ''
    const heard: (() => void)[] = []
    const timers: (() => void)[] = []
    const source = {
      read: () => text,
      listen: (on: () => void) => {
        heard.push(on)
        return () => heard.splice(heard.indexOf(on), 1)
      },
      after: (_ms: number, end: () => void) => {
        timers.push(end)
        return () => undefined
      },
    }
    const shown = waitFor(source, 'ready', 1000)
    text = 'starting'
    for (const on of heard.slice()) on()
    text = 'starting\nready on :3000'
    for (const on of heard.slice()) on()
    expect(await shown).toEqual({ text: 'starting\nready on :3000', shown: true })
    expect(heard).toHaveLength(0)
    const late = waitFor(source, 'never', 1000)
    for (const end of timers.splice(0)) end()
    expect(await late).toEqual({ text: 'starting\nready on :3000', shown: false })
  })
})
