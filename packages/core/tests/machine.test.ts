/**
 * The daemon itself on the localixd screen: its facts asked once it is ready and shown as it
 * answers; a restart sent and a refused one said; its log read and followed while the screen
 * asks, new lines after the old, at most the lines kept, and nothing kept once it stops.
 */
import { describe, expect, test } from 'bun:test'

import type { LogView, MachineView } from '@localix-code/contracts'
import { LOG_LINES_KEPT } from '@localix-code/contracts'

import { Driver, plain } from './support/driver.ts'
import { initResult } from './support/fixtures.ts'

const machine = (driver: Driver) => plain(driver.replayed().machine) as MachineView | null
const log = (driver: Driver) => plain(driver.replayed().log) as LogView

const INFO = {
  daemon: { version: '0.7.0', startedAt: '2026-12-08T10:00:00Z', uptimeSeconds: 5 },
  protocol: 5,
  pid: 42,
  folder: '/home/dev/.localixd',
  logFile: '/home/dev/.localixd/daemon.log',
  socket: '/home/dev/.localixd/daemon.sock',
  store: { path: '/home/dev/.localixd/daemon.db', format: 7, bytes: 4096 },
  link: { state: 'up', url: 'https://remote.example', since: '2026-12-08T10:00:01Z' },
  program: { path: '/home/dev/.localixd/bin/localixd', place: 'own' },
  restartable: true,
}

const line = (event: string) => ({ kind: 'line', level: 'info', event, fields: { a: '1' } })

describe('the daemon on its screen', () => {
  test('its facts are asked once it is ready and shown as it answers', () => {
    const driver = new Driver().ready()
    expect(driver.count('_ai.localix/daemon/info')).toBe(1)
    driver.answer('_ai.localix/daemon/info', INFO)
    expect(machine(driver)).toEqual({
      version: '0.7.0',
      startedAt: '2026-12-08T10:00:00Z',
      protocol: 5,
      pid: 42,
      folder: '/home/dev/.localixd',
      logFile: '/home/dev/.localixd/daemon.log',
      socket: '/home/dev/.localixd/daemon.sock',
      tcp: null,
      store: { format: 7, bytes: 4096 },
      link: { state: 'up', url: 'https://remote.example' },
      program: { path: '/home/dev/.localixd/bin/localixd', place: 'own' },
      restartable: true,
    })
  })

  test('a restart is sent; a refused one is said', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'daemon.restart' })
    expect(driver.count('_ai.localix/daemon/restart')).toBe(1)
    const effects = driver.fail('_ai.localix/daemon/restart', -32003, 'Not allowed')
    expect(effects.some((effect) => 'text' in effect && effect.text.includes('restart'))).toBe(true)
  })

  test('the log is read and followed, new lines after the last read', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'daemon.log', on: true })
    expect(driver.last('_ai.localix/daemon/logs')?.params).toEqual({ lines: 200 })
    expect(driver.last('_ai.localix/daemon/logs/follow')?.params).toEqual({ on: true })
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/daemon/log',
      params: { entries: [line('new')], missed: 2 },
    })
    driver.answer('_ai.localix/daemon/logs', {
      entries: [line('old'), { kind: 'text', text: 'not json' }],
    })
    const now = log(driver)
    expect(now.following).toBe(true)
    expect(now.missed).toBe(2)
    expect(now.lines.map((entry) => entry.event)).toEqual(['old', 'not json', 'new'])
    expect(now.lines[1]?.level).toBeNull()
  })

  test('no more than the lines kept, the newest last', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'daemon.log', on: true })
    const many = Array.from({ length: LOG_LINES_KEPT + 5 }, (_, at) => line(`e${at}`))
    driver.line({ jsonrpc: '2.0', method: '_ai.localix/daemon/log', params: { entries: many } })
    const lines = log(driver).lines
    expect(lines.length).toBe(LOG_LINES_KEPT)
    expect(lines.at(-1)?.event).toBe(`e${LOG_LINES_KEPT + 4}`)
  })

  test('stopped, it is told to the daemon and nothing is kept; lines after are dropped', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'daemon.log', on: true })
    driver.intent({ type: 'daemon.log', on: false })
    expect(driver.last('_ai.localix/daemon/logs/follow')?.params).toEqual({ on: false })
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/daemon/log',
      params: { entries: [line('late')] },
    })
    expect(log(driver)).toEqual({ following: false, lines: [], missed: 0 })
  })
})

describe('the log over a link that dropped', () => {
  test('starts over: no line twice, none out of order', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'daemon.log', on: true })
    driver.answer('_ai.localix/daemon/logs', { entries: [line('one'), line('two')] })
    driver.event({ kind: 'exited', code: 0, signal: null, stderr: '' })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    expect(driver.count('_ai.localix/daemon/logs')).toBe(2)
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/daemon/log',
      params: { entries: [line('four')] },
    })
    driver.answer('_ai.localix/daemon/logs', {
      entries: [line('one'), line('two'), line('three')],
    })
    const now = log(driver)
    expect(now.following).toBe(true)
    expect(now.lines.map((entry) => entry.event)).toEqual(['one', 'two', 'three', 'four'])
  })
})

describe('the daemon asked what it is', () => {
  test('a device that may not manage the machine asks in vain, and is told nothing', () => {
    // A device with the role Work or View: the machine's own facts are a manager's, so the
    // refusal is the expected answer, not a failure to tell the person of at every connection.
    const driver = new Driver().ready()
    const effects = driver.fail('_ai.localix/daemon/info', -32003, 'this device may not do that')
    expect(effects.filter((effect) => effect.kind === 'notify')).toEqual([])
    expect(machine(driver)).toBeNull()
  })

  test('a machine that fails to say what it is is said', () => {
    const driver = new Driver().ready()
    const effects = driver.fail('_ai.localix/daemon/info', -32603, 'the store did not open')
    expect(effects.some((effect) => 'text' in effect && effect.text.includes('what it is'))).toBe(
      true,
    )
  })
})
