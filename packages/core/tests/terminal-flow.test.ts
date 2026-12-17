/**
 * Remote terminal flow control: in-flight scroll and resize calls coalesce so bursts over
 * higher-latency links send at most one RPC per round trip instead of piling up queues.
 */
import { describe, expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'

describe('remote terminal flow control', () => {
  test('in-flight scrolls and resizes coalesce so remote bursts send one call per round trip', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', id: 'mac-2', cols: 44, rows: 20 })
    // Show sent the initial resize; further resizes while it is in flight keep only the latest.
    driver.intent({ type: 'term.size', cols: 60, rows: 25 })
    driver.intent({ type: 'term.size', cols: 80, rows: 30 })
    expect(driver.count('_ai.localix/terminals/resize')).toBe(1)
    driver.answer('_ai.localix/terminals/resize', {})
    expect(driver.count('_ai.localix/terminals/resize')).toBe(2)
    expect(driver.last('_ai.localix/terminals/resize')?.params).toEqual({
      terminalId: 'mac-2',
      cols: 80,
      rows: 30,
    })
    // A duplicate resize for the already-sent target size is skipped.
    driver.intent({ type: 'term.size', cols: 80, rows: 30 })
    driver.answer('_ai.localix/terminals/resize', {})
    expect(driver.count('_ai.localix/terminals/resize')).toBe(2)

    // First scroll goes out immediately; subsequent scrolls while in flight sum into one call.
    driver.intent({ type: 'term.scroll', by: -3 })
    driver.intent({ type: 'term.scroll', by: -4 })
    driver.intent({ type: 'term.scroll', by: -5 })
    expect(driver.count('_ai.localix/terminals/scroll')).toBe(1)
    expect(driver.last('_ai.localix/terminals/scroll')?.params).toEqual({
      terminalId: 'mac-2',
      by: -3,
    })
    driver.answer('_ai.localix/terminals/scroll', {})
    expect(driver.count('_ai.localix/terminals/scroll')).toBe(2)
    expect(driver.last('_ai.localix/terminals/scroll')?.params).toEqual({
      terminalId: 'mac-2',
      by: -9,
    })
    // Jumping to Latest cancels any queued relative scroll and sends scrollTo immediately.
    driver.intent({ type: 'term.scroll', by: -2 })
    driver.intent({ type: 'term.scroll', by: null })
    expect(driver.last('_ai.localix/terminals/scrollTo')?.params).toEqual({ terminalId: 'mac-2' })
    driver.answer('_ai.localix/terminals/scroll', {})
    driver.answer('_ai.localix/terminals/scrollTo', {})
    expect(driver.count('_ai.localix/terminals/scroll')).toBe(2)
  })

  test('reclaims desktop size after a second device resizes the same terminal', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', id: 'shared-1', cols: 120, rows: 36 })
    driver.answer('_ai.localix/terminals/attach', {})
    driver.answer('_ai.localix/terminals/resize', {})
    expect(driver.count('_ai.localix/terminals/resize')).toBe(1)

    // Another device (phone) resizes the same PTY to 42x26 and the daemon broadcasts the new frame.
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/terminals/frame',
      params: {
        terminalId: 'shared-1',
        cols: 42,
        rows: 26,
        full: true,
        lines: [{ id: 1, y: 0, spans: [{ x: 0, text: '$ ' }] }],
        styles: [],
        alternate: false,
        scroll: { total: 26, offset: 0, len: 26 },
      },
    })

    // Returning focus to the desktop reclaims 120x36 instead of skipping it as a stale duplicate.
    driver.intent({ type: 'term.size', cols: 120, rows: 36 })
    expect(driver.count('_ai.localix/terminals/resize')).toBe(2)
    expect(driver.last('_ai.localix/terminals/resize')?.params).toEqual({
      terminalId: 'shared-1',
      cols: 120,
      rows: 36,
    })
    driver.answer('_ai.localix/terminals/resize', {})
  })
})
