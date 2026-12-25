/**
 * What a person does to a chat while its connection is down, or as it dies: nothing of it is lost,
 * and the last word counts. It is said again on the next connection, the prompts first and the Stop
 * after them.
 */
import { describe, expect, test } from 'bun:test'

import { SID } from './support/driver.ts'
import { back, chat, key, queued, queueOf, text, write } from './support/queued.ts'

const stops = (driver: ReturnType<typeof queued>['driver']) => driver.count('session/cancel')

describe('a Stop pressed over a dead connection', () => {
  test('is told again while its turn goes on, and holds the queue', () => {
    const { driver, daemon } = queued('b')
    daemon.down()
    driver.intent({ type: 'cancel', session: SID })
    const before = stops(driver)
    daemon.up()
    expect(stops(driver)).toBe(before + 1)
    daemon.idle('cancelled')
    expect(daemon.sent).toEqual(['a'])
    expect(chat(driver).queueHeld).toBe('cancelled')
  })

  test('pressed just before it died is told again too', () => {
    const { driver, daemon } = queued()
    driver.intent({ type: 'cancel', session: SID })
    daemon.drop()
    expect(stops(driver)).toBe(2)
  })

  test('is not told again once the turn has ended, whatever runs then', () => {
    const { driver, daemon } = queued('b')
    daemon.down()
    driver.intent({ type: 'cancel', session: SID })
    const before = stops(driver)
    daemon.idle().up()
    expect(daemon.sent).toEqual(['a', 'b'])
    expect(stops(driver)).toBe(before)
  })

  test('is let go with a page that may not say how its turn ended', () => {
    const { driver, daemon } = queued()
    daemon.down()
    driver.intent({ type: 'cancel', session: SID })
    const before = stops(driver)
    daemon.up('behind')
    expect(stops(driver)).toBe(before)
    write(driver, 'n')
    expect(driver.count('_ai.localix/queue/now')).toBe(0)
  })

  test('comes after a message written before it, which waits with the queue', () => {
    const { driver, daemon } = queued()
    daemon.idle().down()
    write(driver, 'n')
    driver.intent({ type: 'cancel', session: SID })
    daemon.up()
    const said = driver.sent().map((message) => message.method)
    expect(said.lastIndexOf('session/cancel')).toBeGreaterThan(
      said.lastIndexOf('_ai.localix/queue/put'),
    )
  })

  test('that put a message back is not told again to the turn another device began', () => {
    const { driver, daemon } = queued()
    daemon.idle()
    daemon.starting = true
    write(driver, 'm')
    daemon.run()
    driver.intent({ type: 'cancel', session: SID })
    daemon.run()
    expect(chat(driver).queueHeld).toBe('cancelled')
    daemon.resumed()
    expect(daemon.sent).toEqual(['a', 'm'])
    const before = stops(driver)
    daemon.drop()
    expect(stops(driver)).toBe(before)
    expect(daemon.idle().sent).toEqual(['a', 'm'])
  })
})

describe('a Stop and then a message, over a dying connection', () => {
  test('the Stop is told again before it: the turn is stopped and the message goes', () => {
    for (const died of ['before', 'after'] as const) {
      const { driver, daemon } = queued('b')
      if (died === 'before') daemon.down()
      driver.intent({ type: 'cancel', session: SID })
      write(driver, 'n')
      const before = stops(driver)
      daemon.drop().up()
      expect(stops(driver)).toBe(before + 1)
      const said = driver.sent().map((message) => message.method)
      expect(said.lastIndexOf('session/cancel')).toBeLessThan(
        said.lastIndexOf('_ai.localix/queue/put'),
      )
      expect(queueOf(driver)).toEqual(['n', 'b'])
      daemon.idle('cancelled')
      expect(daemon.sent).toEqual(['a', 'n'])
    }
  })

  test('a Stop before a message localixd has is not told again: both came', () => {
    const { driver, daemon } = queued('b')
    driver.intent({ type: 'cancel', session: SID })
    write(driver, 'n')
    daemon.run(true)
    const before = stops(driver)
    daemon.drop()
    expect(stops(driver)).toBe(before)
    daemon.idle('cancelled')
    expect(daemon.sent).toEqual(['a', 'n'])
  })

  test('the Stop is let go once its turn has ended, whatever runs then', () => {
    const { driver, daemon } = queued('b')
    daemon.down()
    driver.intent({ type: 'cancel', session: SID })
    write(driver, 'n')
    const before = stops(driver)
    daemon.idle().up()
    expect(daemon.sent).toEqual(['a', 'b'])
    expect(stops(driver)).toBe(before)
    expect(queueOf(driver)).toEqual(['n'])
  })

  test('a Stop between two messages is told again between them', () => {
    const { driver, daemon } = queued()
    daemon.idle().down()
    write(driver, 'm')
    driver.intent({ type: 'cancel', session: SID })
    write(driver, 'n')
    const from = driver.sent().length
    daemon.up()
    const said = driver.sent().slice(from)
    expect(
      said.flatMap(({ method }) =>
        method === 'session/cancel' || method === '_ai.localix/queue/put' ? [method] : [],
      ),
    ).toEqual(['_ai.localix/queue/put', 'session/cancel', '_ai.localix/queue/put'])
    daemon.idle('cancelled')
    expect(daemon.sent).toEqual(['a', 'm', 'n'])
  })
})

describe('what is asked of the queue while the connection is down', () => {
  test('Send now: the turn is stopped for it on the next connection', () => {
    const { driver, daemon } = queued('b', 'c')
    daemon.down()
    driver.intent({ type: 'queue.now', session: SID, key: key('c') })
    daemon.up()
    expect(queueOf(driver)).toEqual(['c', 'b'])
    daemon.idle('cancelled')
    expect(daemon.sent).toEqual(['a', 'c'])
  })

  test('Resume and Remove: done on the next connection, once', () => {
    const { driver, daemon } = queued('b', 'c')
    daemon.idle('error').down()
    driver.intent({ type: 'queue.remove', session: SID, key: key('b') })
    driver.intent({ type: 'queue.resume', session: SID })
    daemon.up()
    expect(daemon.sent).toEqual(['a', 'c'])
    const asked = driver.sent().length
    daemon.drop()
    const after = driver.sent().slice(asked)
    expect(after.filter((message) => message.method?.includes('/queue/'))).toEqual([])
  })

  test('the last word counts between a Stop and a word to go on', () => {
    const { driver, daemon } = queued('b')
    daemon.down()
    driver.intent({ type: 'queue.now', session: SID, key: key('b') })
    driver.intent({ type: 'cancel', session: SID })
    daemon.up().idle('cancelled')
    expect(daemon.sent).toEqual(['a'])
    const other = queued('b')
    other.daemon.down()
    other.driver.intent({ type: 'cancel', session: SID })
    other.driver.intent({ type: 'queue.now', session: SID, key: key('b') })
    other.daemon.up().idle('cancelled')
    expect(other.daemon.sent).toEqual(['a', 'b'])
  })

  test('Edit and Merge of messages told light: read, and done, once it is back', () => {
    for (const during of [true, false]) {
      const { driver, daemon } = queued('b', 'c')
      daemon.prompts = daemon.prompts.map((each) => ({ ...each, left: 9 }))
      daemon.tell()
      if (during) daemon.down()
      driver.intent({ type: 'queue.edit', session: SID, key: key('b') })
      daemon.down().up()
      expect(back(driver).map((each) => each.parts)).toEqual([text('b')])
      write(driver, 'd')
      daemon.run().down()
      driver.intent({ type: 'queue.merge', session: SID, key: key('m') })
      daemon.up()
      expect(queueOf(driver)).toEqual(['m'])
    }
  })

  test('Edit of one another device took meanwhile brings nothing back here', () => {
    const { driver, daemon } = queued('b')
    daemon.down()
    driver.intent({ type: 'queue.edit', session: SID, key: key('b') })
    daemon.taken('b')
    daemon.up()
    expect(back(driver)).toEqual([])
    expect(queueOf(driver)).toEqual([])
  })
})

describe('what was asked and not answered as the connection dropped', () => {
  test('a Resume whose answer was lost lets go of no hold that came after it', () => {
    for (const stop of ['cancelled', 'error']) {
      const { driver, daemon } = queued('b', 'c')
      driver.intent({ type: 'cancel', session: SID })
      daemon.run().idle('cancelled')
      driver.intent({ type: 'queue.resume', session: SID })
      daemon.run(true)
      expect(daemon.sent).toEqual(['a', 'b'])
      // Another device stops it, or it fails, before this one is back.
      if (stop === 'cancelled') daemon.stop()
      daemon.idle(stop).drop()
      expect(daemon.sent).toEqual(['a', 'b'])
      expect(chat(driver).queueHeld).toBe(stop as 'cancelled')
      driver.intent({ type: 'queue.resume', session: SID })
      daemon.run()
      expect(daemon.sent).toEqual(['a', 'b', 'c'])
    }
  })

  test('Send now of one that may have gone since is not said twice', () => {
    const { driver, daemon } = queued('b', 'c')
    driver.intent({ type: 'queue.now', session: SID, key: key('c') })
    daemon.run(true)
    // The agent ended as it was given it: it stands first, and nobody knows whether it went.
    daemon.turn = false
    daemon.stands += 1
    daemon.held = { reason: 'error' }
    daemon.prompts = daemon.prompts.map((each) =>
      each.key === 'c' ? { ...each, state: 'unsure' } : each,
    )
    daemon.drop()
    expect(daemon.sent).toEqual(['a'])
    expect(chat(driver).queueHeld).toBe('error')
  })

  test('a Merge whose answer was lost is done once', () => {
    for (const arrived of [true, false]) {
      const { driver, daemon } = queued('b', 'c')
      driver.intent({ type: 'queue.merge', session: SID, key: key('m') })
      if (arrived) daemon.run(true)
      daemon.drop()
      expect(queueOf(driver)).toEqual(['m'])
      expect(chat(driver).items.filter((item) => 'level' in item)).toEqual([])
    }
  })
})
