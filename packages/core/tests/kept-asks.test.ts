/**
 * An agent's question when the connection to its machine drops for a moment: its card stands, an
 * answer given meanwhile reaches the same question asked again, and never another.
 */
import { describe, expect, test } from 'bun:test'

import type { AskId } from '@localix-code/contracts'

import { ASKED_AGAIN_MS } from '../src/kept-asks.ts'
import { Driver, SID } from './support/driver.ts'
import { initResult, LIST_RESULT, PAGE_RESULT, PERMISSION, pageResult } from './support/fixtures.ts'

const asked = (id: number, call = 'call-1'): string =>
  PERMISSION.replace('"id":41', `"id":${String(id)}`).replaceAll('call-1', call)

function open(): Driver {
  const driver = new Driver()
  driver.event({ kind: 'far' })
  driver.ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', PAGE_RESULT)
  driver.line(asked(41))
  return driver
}
const drop = (driver: Driver, kind: 'transient' | 'trust' = 'transient') =>
  driver.event({
    kind: 'exited',
    code: 1,
    signal: null,
    stderr: '',
    ended: { kind, retryAfter: null, chance: 0 },
  })
function back(driver: Driver): void {
  driver.event({ kind: 'spawned' })
  driver.answer('initialize', initResult())
  driver.answer('session/list', LIST_RESULT)
  driver.answer('session/resume', pageResult([], { from: 'after', cursor: 'Kq3vX9mT2bLw:12' }))
}
const cards = (driver: Driver) => driver.view.open[SID]?.asks.map((ask): string => ask.id)
const allow = (driver: Driver, id: string) =>
  driver.intent({
    type: 'answer',
    session: SID,
    ask: id as AskId,
    answer: { kind: 'option', option: 'allow' },
  })
const replies = (driver: Driver) => driver.of('reply').length

describe('a question through a drop', () => {
  test('its card stands until it is asked again, and is one card then', () => {
    const driver = open()
    drop(driver)
    expect(cards(driver)).toEqual(['41'])
    back(driver)
    expect(cards(driver)).toEqual(['41'])
    driver.line(asked(7))
    expect(cards(driver)).toEqual(['7'])
    allow(driver, '7')
    expect(cards(driver)).toEqual([])
    expect(replies(driver)).toBe(1)
  })

  test('an answer given meanwhile goes to it once, with no card again', () => {
    const driver = open()
    drop(driver)
    allow(driver, '41')
    expect(cards(driver)).toEqual([])
    expect(replies(driver)).toBe(0)
    back(driver)
    driver.line(asked(7))
    expect(cards(driver)).toEqual([])
    expect(replies(driver)).toBe(1)
    driver.line(asked(8))
    expect(cards(driver)).toEqual(['8'])
    expect(replies(driver)).toBe(1)
  })

  test('an answer is never given to another question, not even one with the same id', () => {
    const driver = open()
    drop(driver)
    allow(driver, '41')
    back(driver)
    driver.line(asked(41, 'call-2'))
    expect(cards(driver)).toEqual(['41'])
    expect(replies(driver)).toBe(0)
  })

  test('one not asked again goes soon after its chat is back, and an answer with it', () => {
    const driver = open()
    drop(driver)
    back(driver)
    driver.now += ASKED_AGAIN_MS
    driver.event({ kind: 'due' })
    expect(cards(driver)).toEqual([])
    expect(driver.view.open[SID]?.turn.state).not.toBe('waiting')
  })

  test('a connection that will not mend leaves none', () => {
    const driver = open()
    drop(driver, 'trust')
    expect(cards(driver)).toEqual([])
  })

  test('an answer held as the person stops the chat is given to nothing', () => {
    const driver = open()
    drop(driver)
    allow(driver, '41')
    driver.intent({ type: 'cancel', session: SID })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    driver.line(asked(7))
    expect(replies(driver)).toBe(0)
  })

  test('each chat has its own time, and a new drop starts it over', () => {
    const driver = open()
    drop(driver)
    allow(driver, '41')
    back(driver)
    driver.now += ASKED_AGAIN_MS - 1
    drop(driver)
    driver.now += ASKED_AGAIN_MS
    driver.event({ kind: 'due' })
    back(driver)
    driver.line(asked(7))
    expect(replies(driver)).toBe(1)
  })
})

describe('an answer to a line gone dead', () => {
  test('an answer given to a line that was dead already is given again', () => {
    const driver = open()
    allow(driver, '41')
    expect(replies(driver)).toBe(1)
    driver.now += 6_000
    drop(driver)
    back(driver)
    driver.line(asked(7))
    expect(replies(driver)).toBe(2)
    expect(cards(driver)).toEqual([])
  })

  test('an answer long given is no answer to the same question asked anew', () => {
    const driver = open()
    allow(driver, '41')
    driver.now += 60_000
    drop(driver)
    back(driver)
    driver.line(asked(7))
    expect(replies(driver)).toBe(1)
    expect(cards(driver)).toEqual(['7'])
  })

  test('answered on a hidden phone whose line is dead: the line is found and made anew for it', () => {
    const driver = open()
    driver.event({ kind: 'presence', shown: false, online: true, away: 0, moved: false })
    const info = '_ai.localix/daemon/info'
    const before = driver.count(info)
    allow(driver, '41')
    driver.now += 4_000
    driver.event({ kind: 'due' })
    expect(driver.count(info)).toBe(before + 1)
    driver.now += 2_000
    expect(driver.event({ kind: 'due' }).some((effect) => effect.kind === 'kill')).toBe(true)
    drop(driver)
    expect(driver.of('spawn').length).toBeGreaterThan(0)
  })
})
