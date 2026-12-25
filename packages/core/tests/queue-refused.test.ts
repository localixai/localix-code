/**
 * What a person wrote that localixd did not take: it comes back into the field it was written in,
 * with why, and is shown nowhere as sent. The put itself is refused, or the chat it is for cannot be
 * opened on this connection, where no word of the chat would come back.
 */
import { describe, expect, test } from 'bun:test'

import type { Driver } from './support/driver.ts'
import { SID } from './support/driver.ts'
import { back, chat, key, opened, queued, queueOf, said, text, write } from './support/queued.ts'
import { DaemonQueue } from './support/daemon-queue.ts'

const PUT = '_ai.localix/queue/put'
const REMOVE = '_ai.localix/queue/remove'
const RESUME = 'session/resume'

const refuse = (driver: Driver) => driver.fail(RESUME, -32603, 'the agent did not start')

/** What came back into the field, and why. */
const returned = (driver: Driver) =>
  back(driver).map((each) => ('back' in each ? [each.parts, each.back?.said] : [each.parts]))

test('a put refused in an idle chat leaves nothing in the conversation', () => {
  const driver = opened()
  write(driver, 'a')
  expect(said(driver)).toEqual(['a sent'])
  driver.fail(PUT, -32603, 'the store did not keep it')
  expect(said(driver)).toEqual([])
  expect(queueOf(driver)).toEqual([])
  expect(returned(driver)).toEqual([
    [text('a'), 'The message was not sent: The daemon failed: the store did not keep it'],
  ])
})

describe('a chat that could not be opened', () => {
  test('is opened again by the next message, which goes once it is open', () => {
    const { driver, daemon } = queued()
    daemon.idle().down().greet()
    refuse(driver)
    const [opens, puts] = [driver.count(RESUME), driver.count(PUT)]
    write(driver, 'n')
    expect(driver.count(RESUME)).toBe(opens + 1)
    expect(driver.count(PUT)).toBe(puts)
    daemon.open()
    expect(daemon.sent).toEqual(['a', 'n'])
    expect(said(driver)).toEqual(['a confirmed', 'n confirmed'])
  })

  test('gives the message back when it is refused again', () => {
    const { driver, daemon } = queued()
    daemon.idle().down().greet()
    refuse(driver)
    const calls = [driver.count(PUT), driver.count(REMOVE)]
    write(driver, 'n')
    refuse(driver)
    expect(returned(driver)).toHaveLength(1)
    expect(returned(driver)[0]?.[0]).toEqual(text('n'))
    expect(said(driver)).toEqual(['a confirmed'])
    expect([driver.count(PUT), driver.count(REMOVE)]).toEqual(calls)
  })

  test('takes back what may have arrived before it gives it back, and leaves what went', () => {
    for (const arrived of [true, false]) {
      const { driver, daemon } = queued()
      write(driver, 'b')
      if (arrived) daemon.run(true)
      daemon.down().greet()
      refuse(driver)
      expect(back(driver)).toEqual([])
      daemon.run()
      expect(daemon.keys).toEqual([])
      expect(returned(driver).map(([parts]) => parts)).toEqual([text('b')])
      expect(queueOf(driver)).toEqual([])
    }
    const driver = opened()
    const daemon = new DaemonQueue(driver)
    write(driver, 'a')
    daemon.run(true).down().greet()
    refuse(driver)
    daemon.run()
    expect(back(driver)).toEqual([])
    expect(daemon.sent).toEqual(['a'])
  })
})

test('nothing is asked of a chat before it is open, and then once', () => {
  const { driver, daemon } = queued('b', 'c')
  daemon.down().greet()
  const before = driver.count(REMOVE)
  driver.intent({ type: 'queue.remove', session: SID, key: key('b') })
  expect(driver.count(REMOVE)).toBe(before)
  daemon.open()
  expect(driver.count(REMOVE)).toBe(before + 1)
  expect(chat(driver).queue.map((each) => String(each.key))).toEqual(['c'])
})
