/**
 * The terminal shown across a drop (TERM-118 E6.4): its viewing was the old connection's, so the
 * new one attaches to it again and the daemon's whole frame brings its screen back, what another
 * device typed meanwhile included; one still being opened when the connection went is not opened
 * a second time, and says it was not reached.
 */
import { describe, expect, test } from 'bun:test'

import { MAIN_PANE, rowText, shownIn } from '@localix-code/contracts'

import { Driver } from './support/driver.ts'
import { dropAndReconnect } from './support/work.ts'

const frame = (terminalId: string, text: string, full = true) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/terminals/frame',
  params: {
    terminalId,
    cols: 44,
    rows: 20,
    full,
    lines: [{ id: 1, y: 0, spans: [{ x: 0, text }] }],
    styles: [],
    alternate: false,
    scroll: { total: 30, offset: 10, len: 20 },
    mouseTaken: true,
  },
})

/** A terminal shown, and the connection dropped and made again. */
function backAfterDrop(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'term.show', id: 'mac-1', cols: 44, rows: 20 })
  driver.line(frame('mac-1', 'before'))
  dropAndReconnect(driver)
  return driver
}

const shownState = (driver: Driver) => shownIn(driver.replayed().terminals, MAIN_PANE)?.state
const firstRow = (driver: Driver) => {
  const line = shownIn(driver.replayed().terminals, MAIN_PANE)?.screen.lines[0]
  return line === undefined ? '' : rowText(line)
}

describe('the terminal shown', () => {
  test('is attached to again on the new connection, at its size', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', id: 'mac-1', cols: 44, rows: 20 })
    dropAndReconnect(driver)
    expect(driver.count('_ai.localix/terminals/attach')).toBe(2)
    // At the size it has: another device's viewing may hold it.
    expect(driver.count('_ai.localix/terminals/resize')).toBe(1)
    expect(shownIn(driver.replayed().terminals, MAIN_PANE)?.state).toEqual({
      at: 'recovering',
      id: 'mac-1',
    })
  })

  test('still opening when the connection went is not opened twice', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.new', cwd: '/code/shop', cols: 44, rows: 20 })
    dropAndReconnect(driver)
    expect(driver.count('_ai.localix/terminals/open')).toBe(1)
    expect(shownIn(driver.replayed().terminals, MAIN_PANE)?.state.at).toBe('failed')
  })

  test('none: nothing is asked', () => {
    const driver = new Driver().ready()
    dropAndReconnect(driver)
    expect(driver.count('_ai.localix/terminals/attach')).toBe(0)
  })
})

describe('a terminal being reached again', () => {
  test('keeps its screen and takes no keys until the daemon’s whole frame, what B typed in it', () => {
    const driver = backAfterDrop()
    expect(firstRow(driver)).toBe('before')
    driver.intent({ type: 'term.keys', keys: [{ type: 'text', text: 'ls\r' }] })
    expect(driver.count('_ai.localix/terminals/input')).toBe(0)
    driver.line(frame('mac-1', 'a row changed', false))
    expect(shownState(driver)?.at).toBe('recovering')
    driver.line(frame('mac-1', 'typed on another device'))
    expect(shownState(driver)).toEqual({ at: 'running', id: 'mac-1' })
    expect(firstRow(driver)).toBe('typed on another device')
  })

  test('shown again meanwhile is not attached to twice', () => {
    const driver = backAfterDrop()
    driver.intent({ type: 'term.show', id: 'mac-1', cols: 44, rows: 20 })
    expect(driver.count('_ai.localix/terminals/attach')).toBe(2)
  })

  test('gone while the device was away has ended', () => {
    const driver = backAfterDrop()
    driver.fail('_ai.localix/terminals/attach', -32602, 'no such terminal')
    expect(shownState(driver)).toEqual({
      at: 'ended',
      id: 'mac-1',
      end: { code: null, signal: null },
    })
  })

  test('no longer this device’s to use says so, its screen cleared', () => {
    const driver = backAfterDrop()
    driver.fail('_ai.localix/terminals/attach', -32003, 'not granted')
    expect(shownState(driver)).toEqual({
      at: 'failed',
      why: 'This device may no longer use this terminal.',
    })
    expect(firstRow(driver)).toBe('')
  })

  test('dropped again while being reached is attached to again on the next connection', () => {
    const driver = backAfterDrop()
    dropAndReconnect(driver)
    expect(driver.count('_ai.localix/terminals/attach')).toBe(3)
    expect(driver.count('_ai.localix/terminals/open')).toBe(0)
    driver.line(frame('mac-1', 'back'))
    expect(shownState(driver)).toEqual({ at: 'running', id: 'mac-1' })
  })

  test('a resize requested while recovering is applied once the full frame arrives', () => {
    const driver = backAfterDrop()
    driver.intent({ type: 'term.size', cols: 100, rows: 32 })
    expect(driver.count('_ai.localix/terminals/resize')).toBe(1)
    driver.line(frame('mac-1', 'back'))
    expect(driver.count('_ai.localix/terminals/resize')).toBe(2)
    expect(driver.last('_ai.localix/terminals/resize')?.params).toEqual({
      terminalId: 'mac-1',
      cols: 100,
      rows: 32,
    })
  })

  test('split panes sharing one terminal both transition if re-attach fails', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', pane: 'left', id: 'shared-1', cols: 44, rows: 20 })
    driver.intent({ type: 'term.show', pane: 'right', id: 'shared-1', cols: 44, rows: 20 })
    dropAndReconnect(driver)
    driver.fail('_ai.localix/terminals/attach', -32602, 'no such terminal')
    expect(shownIn(driver.replayed().terminals, 'left')?.state.at).toBe('ended')
    expect(shownIn(driver.replayed().terminals, 'right')?.state.at).toBe('ended')
  })
})
