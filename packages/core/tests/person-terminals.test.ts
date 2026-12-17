/**
 * The person's terminals on the daemon, as every host sees them: the list as the daemon keeps it
 * (a terminal opened on another device among them, its state the record that wants the person
 * most), a new shell opened in a folder and shown, another device's terminal shown and sized to
 * this one, what the person types and scrolls sent back, its frames folded into the screen with
 * where the view is in the history, its title and password reading kept, and hiding it detaching
 * while the program runs on. A sign-in program's frames still go to the sign-in.
 */
import { describe, expect, test } from 'bun:test'

import { MAIN_PANE, rowText, shownIn } from '@localix-code/contracts'

import { Driver } from './support/driver.ts'
import { GRANT } from './support/fixtures.ts'

const frame = (terminalId: string, text: string, scroll = { total: 30, offset: 10, len: 20 }) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/terminals/frame',
  params: {
    terminalId,
    cols: 44,
    rows: 20,
    full: true,
    lines: [{ id: 1, y: 0, spans: [{ x: 0, text }] }],
    styles: [],
    alternate: false,
    scroll,
    mouseTaken: true,
  },
})

const note = (method: string, params: object) => ({ jsonrpc: '2.0', method, params })

const listed = {
  terminals: [
    {
      terminalId: 'mac-1',
      source: { kind: 'shell' },
      cwd: '/Users/ana/shop',
      cols: 160,
      rows: 48,
      title: 'claude',
      foreground: { pid: 7, argv: ['/usr/local/bin/claude', '--continue'] },
      status: [{ state: 'working' }, { id: 'a1', state: 'blocked', needs: 'permission' }],
    },
    {
      terminalId: 'mac-2',
      source: { kind: 'shell' },
      cwd: '/Users/ana/shop',
      cols: 80,
      rows: 24,
      foreground: { pid: 9, argv: ['-zsh'] },
      exited: { code: 0 },
    },
  ],
}

describe('the person’s terminals on the daemon', () => {
  test('the list is the daemon’s, each with its program and the state that wants the person most', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.list' })
    driver.answer('_ai.localix/terminals/list', listed)
    const list = driver.view.terminals.list ?? []
    expect(list.map((each) => [each.id, each.program, each.state, each.title])).toEqual([
      ['mac-1', 'claude', 'blocked', 'claude'],
      ['mac-2', 'zsh', null, null],
    ])
    expect(list[1]?.end).toEqual({ code: 0, signal: null })
  })

  test('a row follows what the daemon tells of its terminal: program, folder, title, state', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.list' })
    driver.answer('_ai.localix/terminals/list', listed)
    const row = () => driver.view.terminals.list?.find((each) => each.id === 'mac-2')
    driver.line(
      note('_ai.localix/terminals/foreground', {
        terminalId: 'mac-2',
        foreground: { pid: 7, argv: ['/usr/bin/vim', 'README.md'], cwd: '/Users/ana/shop/docs' },
      }),
    )
    expect([row()?.program, row()?.folder]).toEqual(['vim', '/Users/ana/shop/docs'])
    driver.line(note('_ai.localix/terminals/folder', { terminalId: 'mac-2', folder: '/tmp' }))
    driver.line(note('_ai.localix/terminals/title', { terminalId: 'mac-2', title: 'notes' }))
    driver.line(
      note('_ai.localix/terminals/status', {
        terminalId: 'mac-2',
        status: [{ id: 'a', state: 'working' }],
      }),
    )
    expect([row()?.folder, row()?.title, row()?.state]).toEqual(['/tmp', 'notes', 'working'])
    // A terminal the list does not hold is left alone.
    driver.line(note('_ai.localix/terminals/folder', { terminalId: 'gone', folder: '/x' }))
    expect(driver.view.terminals.list?.map((each) => each.id)).toEqual(['mac-1', 'mac-2'])
  })

  test('a new shell opens in the folder at this device’s size, then shows', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.new', cwd: '/Users/ana/shop', cols: 44, rows: 20 })
    expect(driver.last('_ai.localix/terminals/open')?.params).toEqual({
      source: { kind: 'shell' },
      cwd: '/Users/ana/shop',
      cols: 44,
      rows: 20,
    })
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.state).toEqual({ at: 'opening' })
    driver.answer('_ai.localix/terminals/open', { terminalId: 'p-1' })
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.state).toEqual({ at: 'running', id: 'p-1' })
    driver.line(frame('p-1', 'ana@phone shop % '))
    const shown = shownIn(driver.view.terminals, MAIN_PANE)
    expect(rowText(shown?.screen.lines[0] ?? [])).toBe('ana@phone shop %')
    expect([shown?.back, shown?.history, shown?.mouse]).toEqual([0, 30, true])
  })

  test('another device’s terminal is viewed and sized to this one; hiding lets it run on', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.list' })
    driver.answer('_ai.localix/terminals/list', listed)
    driver.intent({ type: 'term.show', id: 'mac-1', cols: 44, rows: 20 })
    expect(driver.last('_ai.localix/terminals/attach')?.params).toEqual({ terminalId: 'mac-1' })
    expect(driver.last('_ai.localix/terminals/resize')?.params).toEqual({
      terminalId: 'mac-1',
      cols: 44,
      rows: 20,
    })
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.title).toBe('claude')
    driver.intent({ type: 'term.hide' })
    expect(driver.last('_ai.localix/terminals/detach')?.params).toEqual({ terminalId: 'mac-1' })
    expect(driver.count('_ai.localix/terminals/close')).toBe(0)
    expect(shownIn(driver.view.terminals, MAIN_PANE)).toBeNull()
  })
})

describe('the shown terminal', () => {
  test('typing, scrolling back and to the screen go to the shown terminal', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', id: 'mac-2', cols: 44, rows: 20 })
    driver.intent({ type: 'term.keys', keys: [{ type: 'text', text: 'ls' }] })
    expect(driver.last('_ai.localix/terminals/input')?.params).toEqual({
      terminalId: 'mac-2',
      events: [{ type: 'text', text: 'ls' }],
    })
    driver.intent({ type: 'term.scroll', by: -12 })
    expect(driver.last('_ai.localix/terminals/scroll')?.params).toEqual({
      terminalId: 'mac-2',
      by: -12,
    })
    driver.line(frame('mac-2', 'older', { total: 100, offset: 40, len: 20 }))
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.back).toBe(40)
    driver.intent({ type: 'term.scroll', by: null })
    expect(driver.last('_ai.localix/terminals/scrollTo')?.params).toEqual({ terminalId: 'mac-2' })
  })
})

describe('terminal lifecycle and errors', () => {
  test('its title, a password read and its end are kept beside its screen', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', id: 'mac-2', cols: 44, rows: 20 })
    driver.line(note('_ai.localix/terminals/title', { terminalId: 'mac-2', title: 'vim notes' }))
    driver.line(note('_ai.localix/terminals/secret', { terminalId: 'mac-2', reading: true }))
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.title).toBe('vim notes')
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.secret).toBe(true)
    driver.line(note('_ai.localix/terminals/exited', { terminalId: 'mac-2', code: 2 }))
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.state).toEqual({
      at: 'ended',
      id: 'mac-2',
      end: { code: 2, signal: null },
    })
  })

  test('a terminal a client closed goes quietly: no end is kept, and its pane is let go', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/terminals/list', listed)
    driver.intent({ type: 'term.show', id: 'mac-1', cols: 44, rows: 20 })
    // A sign-in the person cancelled: the program's echo of the hang-up (129) is not news.
    driver.line(note('_ai.localix/terminals/exited', { terminalId: 'mac-1', closed: true }))
    expect(driver.view.terminals.list?.map((entry) => entry.id)).toEqual(['mac-2'])
    expect(shownIn(driver.view.terminals, MAIN_PANE)).toBeNull()
  })

  test('closing ends the program on every device and lists again', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', id: 'mac-2', cols: 44, rows: 20 })
    driver.intent({ type: 'term.close', id: 'mac-2' })
    expect(driver.last('_ai.localix/terminals/close')?.params).toEqual({ terminalId: 'mac-2' })
    expect(shownIn(driver.view.terminals, MAIN_PANE)).toBeNull()
    // Once as the connection was made, once more after the close.
    expect(driver.count('_ai.localix/terminals/list')).toBe(2)
  })

  test('a terminal that cannot be viewed says why', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', id: 'gone', cols: 44, rows: 20 })
    driver.fail('_ai.localix/terminals/attach', -32602, 'no terminal gone')
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.state).toEqual({
      at: 'failed',
      why: 'no terminal gone',
    })
  })
})

describe('a find in the shown terminal', () => {
  test('a find goes to the shown terminal, and its frames say where it stands', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'term.show', id: 'mac-2', cols: 44, rows: 20 })
    driver.intent({ type: 'term.find', find: { type: 'query', text: 'err', case: false } })
    expect(driver.last('_ai.localix/terminals/find')?.params).toEqual({
      terminalId: 'mac-2',
      find: { type: 'query', text: 'err', case: false },
    })
    driver.intent({ type: 'term.find', find: { type: 'previous' } })
    expect(driver.last('_ai.localix/terminals/find')?.params).toEqual({
      terminalId: 'mac-2',
      find: { type: 'previous' },
    })
    const found = frame('mac-2', 'an err and an err')
    Object.assign(found.params, {
      matches: [
        { y: 0, from: 3, to: 5 },
        { y: 0, from: 14, to: 16 },
      ],
      current: { y: 0, from: 14, to: 16 },
      found: { at: 2, total: 7 },
    })
    driver.line(found)
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.screen.found).toEqual({
      marks: [
        { y: 0, from: 3, to: 5 },
        { y: 0, from: 14, to: 16 },
      ],
      current: { y: 0, from: 14, to: 16 },
      at: 2,
      total: 7,
    })
    driver.intent({ type: 'term.find', find: { type: 'close' } })
    driver.line(frame('mac-2', 'an err and an err'))
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.screen.found).toBeNull()
  })
})

/** Why a new shell failed, when localixd refused it for `reason`. */
function refusedFor(reason: string): string | null {
  const driver = new Driver().ready()
  driver.intent({ type: 'term.new', cwd: '/Users/ana/shop', cols: 44, rows: 20 })
  const data = { reason, capability: 'terminals.shell' }
  driver.fail('_ai.localix/terminals/open', -32003, 'raw words of localixd', data)
  const state = shownIn(driver.view.terminals, MAIN_PANE)?.state
  return state?.at === 'failed' ? state.why : null
}

test('a shell the machine’s owner did not allow says why in a person’s words', () => {
  expect(refusedFor('denied')).toBe('The machine’s owner said no to a terminal for this device.')
  expect(refusedFor('nobody-to-ask')).toBe(
    'A terminal needs a yes on the machine: open Localix Code there, then try again.',
  )
  expect(refusedFor('timeout')).toBe(
    'Nobody on the machine answered in time. Open Localix Code there, then try again.',
  )
  expect(refusedFor('not-granted')).toBe('raw words of localixd')
})

/** The machine telling this device its grant, with what `access` adds to it. */
const told = (access: Record<string, unknown>) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/access/changed',
  params: { access: { device: 'web-1', name: 'Chrome', decisions: GRANT, ...access } },
})

describe('a device the machine gave no role', () => {
  test('is marked so while it has none, and no longer once a role is given', () => {
    const driver = new Driver().ready()
    driver.line(told({ noRole: true }))
    expect(driver.view.connection.noRole).toBe(true)
    driver.line(told({}))
    expect(driver.view.connection.noRole).toBeUndefined()
  })
})

describe('a shell left to the machine’s owner', () => {
  test('a shell the machine’s owner is asked for says so while it waits', () => {
    const driver = new Driver().ready()
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/access/changed',
      params: {
        access: {
          device: 'web-1',
          name: 'Chrome',
          decisions: { ...GRANT, 'terminals.shell': 'ask' },
        },
      },
    })
    expect(driver.view.connection.asked).toEqual(['terminals.shell'])
    driver.intent({ type: 'term.new', cwd: '/Users/ana/shop', cols: 44, rows: 20 })
    expect(shownIn(driver.view.terminals, MAIN_PANE)?.state).toEqual({ at: 'opening', asked: true })
  })
})
