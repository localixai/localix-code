/**
 * Every terminal heard, shown or not: each connection follows them all and lists them, so a
 * terminal that waits, ends or finishes a command off screen is known to the page (the Event
 * Center, "N waiting", the system's notices). A command typed at a shell that ran at least as
 * long as Settings › Terminal › Finished commands asks, and ended while the person was not looking
 * at it, waits for them until they type there; so do a bell rung unseen and a program's note.
 */
import { describe, expect, test } from 'bun:test'

import { UNTOLD } from '@localix-code/contracts'

import { Driver } from './support/driver.ts'
import { dropAndReconnect } from './support/work.ts'

const note = (method: string, params: object) => ({ jsonrpc: '2.0', method, params })

const shell = (terminalId: string) => ({
  terminalId,
  source: { kind: 'shell' },
  cwd: '/Users/ana/shop',
  cols: 80,
  rows: 24,
})

const listedWith = (driver: Driver, ...ids: string[]) =>
  driver.answer('_ai.localix/terminals/list', { terminals: ids.map(shell) })

const row = (driver: Driver, id: string) =>
  driver.view.terminals.list?.find((entry) => entry.id === id)

const ended = (terminalId: string, ranMs: number, exit = 0) =>
  note('_ai.localix/terminals/step', { terminalId, step: 'commandEnded', exit, ranMs })

describe('every terminal followed', () => {
  test('each connection follows the terminals and lists them, a new one again', () => {
    const driver = new Driver().ready()
    expect(driver.count('_ai.localix/terminals/follow')).toBe(1)
    expect(driver.count('_ai.localix/terminals/list')).toBe(1)
    dropAndReconnect(driver)
    expect(driver.count('_ai.localix/terminals/follow')).toBe(2)
  })

  test('a terminal not on screen: its status, its end and how its command ended are kept', () => {
    const driver = new Driver().ready()
    listedWith(driver, 't1')
    driver.line(
      note('_ai.localix/terminals/status', { terminalId: 't1', status: [{ state: 'blocked' }] }),
    )
    expect(row(driver, 't1')?.state).toBe('blocked')
    driver.line(ended('t1', 95_000, 2))
    expect(row(driver, 't1')?.told.command).toMatchObject({ exit: 2, ranMs: 95_000 })
    driver.line(note('_ai.localix/terminals/exited', { terminalId: 't1', code: 1 }))
    expect(row(driver, 't1')?.end).toEqual({ code: 1, signal: null })
  })

  test('a terminal heard of that the list lacks has the list asked again, once at a time', () => {
    const driver = new Driver().ready()
    listedWith(driver, 't1')
    const before = driver.count('_ai.localix/terminals/list')
    driver.line(note('_ai.localix/terminals/title', { terminalId: 't9', title: 'vim' }))
    driver.line(note('_ai.localix/terminals/folder', { terminalId: 't9', folder: '/tmp' }))
    expect(driver.count('_ai.localix/terminals/list')).toBe(before + 1)
    listedWith(driver, 't1', 't9')
    expect(row(driver, 't9')).toBeDefined()
  })

  test('a listing again keeps what each terminal told', () => {
    const driver = new Driver().ready()
    listedWith(driver, 't1')
    driver.line(ended('t1', 60_000))
    driver.intent({ type: 'term.list' })
    listedWith(driver, 't1')
    expect(row(driver, 't1')?.told.command?.ranMs).toBe(60_000)
  })
})

describe('commands that finished out of sight', () => {
  test('a short command is no news; the setting says how long is long', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/prefs/get', { prefs: {} })
    listedWith(driver, 't1')
    driver.line(ended('t1', 29_999))
    expect(row(driver, 't1')?.told).toEqual(UNTOLD)
    driver.intent({ type: 'setting', field: 'commandNotice', value: '10s' })
    driver.line(ended('t1', 12_000))
    expect(row(driver, 't1')?.told.command?.ranMs).toBe(12_000)
  })

  test('Never tells none', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/prefs/get', { prefs: { 'desktop.command-notice': 'off' } })
    listedWith(driver, 't1')
    driver.line(ended('t1', 3_600_000))
    expect(row(driver, 't1')?.told.command).toBeNull()
  })

  test('the terminal shown, in the window the person is at, is in sight; away, it is not', () => {
    const driver = new Driver().ready()
    listedWith(driver, 't1')
    driver.intent({ type: 'term.show', id: 't1', cols: 80, rows: 24 })
    driver.line(ended('t1', 60_000))
    expect(row(driver, 't1')?.told.command).toBeNull()
    driver.intent({ type: 'term.looking', looking: false })
    driver.line(ended('t1', 61_000))
    expect(row(driver, 't1')?.told.command?.ranMs).toBe(61_000)
  })

  test('a later command is news of its own; typing in the terminal answers it all', () => {
    const driver = new Driver().ready()
    listedWith(driver, 't1')
    driver.line(ended('t1', 60_000))
    const first = row(driver, 't1')?.told.command?.n
    driver.line(ended('t1', 70_000))
    expect(row(driver, 't1')?.told.command?.n).not.toBe(first)
    driver.line(note('_ai.localix/terminals/bell', { terminalId: 't1' }))
    driver.intent({ type: 'term.show', id: 't1', cols: 80, rows: 24 })
    expect(row(driver, 't1')?.told.bell).not.toBeNull()
    driver.intent({ type: 'term.keys', keys: [{ type: 'text', text: 'l' }] })
    expect(row(driver, 't1')?.told).toEqual(UNTOLD)
  })
})

describe('bells and notes', () => {
  test('a bell rung unseen waits, rung again it is the same', () => {
    const driver = new Driver().ready()
    listedWith(driver, 't1')
    driver.line(note('_ai.localix/terminals/bell', { terminalId: 't1' }))
    const bell = row(driver, 't1')?.told.bell
    expect(bell).not.toBeNull()
    driver.line(note('_ai.localix/terminals/bell', { terminalId: 't1' }))
    expect(row(driver, 't1')?.told.bell).toBe(bell)
  })

  test('a note is kept as one plain line, its title before its body', () => {
    const driver = new Driver().ready()
    listedWith(driver, 't1')
    const body = `Build\tdone\n${'x'.repeat(300)}`
    driver.line(note('_ai.localix/terminals/notice', { terminalId: 't1', title: 'cargo', body }))
    const words = row(driver, 't1')?.told.note?.words ?? ''
    expect(words.startsWith('cargo: Build done x')).toBe(true)
    expect(words).toHaveLength(200)
  })
})
