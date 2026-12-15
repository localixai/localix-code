/**
 * Several terminals shown at once, each in a pane of its own: each pane attaches its terminal,
 * folds its frames, takes its keys, size and scroll; one terminal shown in two panes is attached
 * once and let go of on the daemon only when neither shows it; a new connection attaches each
 * terminal again once; a pane named by no intent is the main one.
 */
import { describe, expect, test } from 'bun:test'

import { MAIN_PANE, rowText, shownIn } from '@localix-code/contracts'

import { Driver } from './support/driver.ts'
import { dropAndReconnect } from './support/work.ts'

const frame = (terminalId: string, text: string) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/terminals/frame',
  params: {
    terminalId,
    cols: 40,
    rows: 10,
    full: true,
    lines: [{ id: 1, y: 0, spans: [{ x: 0, text }] }],
    styles: [],
    alternate: false,
    scroll: { total: 10, offset: 0, len: 10 },
    mouseTaken: true,
  },
})

const sent = (driver: Driver, method: string) =>
  driver
    .sent()
    .filter((each) => each.method === method)
    .map((each) => (each.params as { terminalId?: string }).terminalId)

const firstRow = (driver: Driver, pane: string) => {
  const row = driver.view.terminals.panes[pane]?.screen.lines[0]
  return row === undefined ? '' : rowText(row).trim()
}

describe('terminals in panes', () => {
  test('two panes show two terminals, each with its own attach, frames and keys', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', pane: 'left', id: 't1', cols: 40, rows: 10 })
    driver.intent({ type: 'term.show', pane: 'right', id: 't2', cols: 40, rows: 10 })
    expect(sent(driver, '_ai.localix/terminals/attach')).toEqual(['t1', 't2'])
    driver.line(frame('t1', 'one'))
    driver.line(frame('t2', 'two'))
    expect(firstRow(driver, 'left')).toBe('one')
    expect(firstRow(driver, 'right')).toBe('two')
    driver.intent({ type: 'term.keys', pane: 'right', keys: [{ type: 'text', text: 'ls' }] })
    expect(sent(driver, '_ai.localix/terminals/input')).toEqual(['t2'])
    driver.intent({ type: 'term.hide', pane: 'left' })
    expect(sent(driver, '_ai.localix/terminals/detach')).toEqual(['t1'])
    expect(driver.view.terminals.panes['right']).toBeDefined()
    expect(driver.view.terminals.panes['left']).toBeUndefined()
  })

  test('one terminal in two panes is attached once and let go of when neither shows it', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', pane: 'left', id: 't1', cols: 40, rows: 10 })
    driver.line(frame('t1', 'shared'))
    driver.intent({ type: 'term.show', pane: 'right', id: 't1', cols: 40, rows: 10 })
    expect(sent(driver, '_ai.localix/terminals/attach')).toEqual(['t1'])
    expect(firstRow(driver, 'right')).toBe('shared')
    driver.line(frame('t1', 'both'))
    expect([firstRow(driver, 'left'), firstRow(driver, 'right')]).toEqual(['both', 'both'])
    driver.intent({ type: 'term.hide', pane: 'left' })
    expect(sent(driver, '_ai.localix/terminals/detach')).toEqual([])
    driver.intent({ type: 'term.hide', pane: 'right' })
    expect(sent(driver, '_ai.localix/terminals/detach')).toEqual(['t1'])
  })

  test('a new terminal opens in the pane that asked; the main pane is the one named by none', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', id: 't1', cols: 40, rows: 10 })
    driver.intent({ type: 'term.new', pane: 'right', cwd: '/w', cols: 40, rows: 10 })
    driver.answer('_ai.localix/terminals/open', { terminalId: 't9' })
    expect(driver.view.terminals.panes['right']?.state).toEqual({ at: 'running', id: 't9' })
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.state).toEqual({ at: 'running', id: 't1' })
  })

  test('a new connection attaches each terminal again, once however many panes show it', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', pane: 'a', id: 't1', cols: 40, rows: 10 })
    driver.intent({ type: 'term.show', pane: 'b', id: 't1', cols: 40, rows: 10 })
    driver.intent({ type: 'term.show', pane: 'c', id: 't2', cols: 40, rows: 10 })
    const before = sent(driver, '_ai.localix/terminals/attach').length
    dropAndReconnect(driver)
    expect(
      sent(driver, '_ai.localix/terminals/attach')
        .slice(before)
        .toSorted((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(['t1', 't2'])
  })
})
