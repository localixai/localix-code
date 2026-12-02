/**
 * The queue behind a running turn, beyond its order: a stop holds it until the person resumes,
 * and a queued prompt sent now goes first and stops the running turn for it, a stop that does
 * not hold the rest. With no turn running, sending now sends at once.
 */
import { describe, expect, test } from 'bun:test'

import { promptKey } from '@localix-code/contracts'

import { Driver, must, plain, SID } from './support/driver.ts'
import { IDLE, REPLAY_COMPLETE, REPLAYED_USER, RESUME_RESULT, RUNNING } from './support/fixtures.ts'

const text = (value: string) => [{ kind: 'text' as const, text: value }]
const key = (raw: string) => must(promptKey(raw))

function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.line(REPLAYED_USER)
  driver.line(REPLAY_COMPLETE)
  driver.answer('session/resume', RESUME_RESULT)
  return driver
}

/** A running turn for `a`, with `rest` queued behind it. */
function queued(...rest: string[]): Driver {
  const driver = opened()
  for (const raw of ['a', ...rest]) {
    driver.intent({ type: 'prompt', session: SID, key: key(raw), parts: text(raw) })
  }
  driver.line(RUNNING)
  return driver
}

const queueOf = (driver: Driver) =>
  plain(driver.view.open[SID]?.queue.map((prompt) => String(prompt.key)))

describe('held and resumed', () => {
  test('a stop holds the queue, and resuming sends its first prompt', () => {
    const driver = queued('b', 'c')
    driver.intent({ type: 'cancel', session: SID })
    driver.line(IDLE('cancelled'))
    expect(driver.view.open[SID]?.queueHeld).toBe(true)
    expect(driver.count('session/prompt')).toBe(1)
    driver.intent({ type: 'queue.resume', session: SID })
    expect(driver.view.open[SID]?.queueHeld).toBe(false)
    expect(driver.last('session/prompt')?.params?.['idempotencyKey']).toBe('b')
    expect(queueOf(driver)).toEqual(['c'])
  })

  test('writing again ends the hold: the queue goes after the new turn', () => {
    const driver = queued('b')
    driver.intent({ type: 'cancel', session: SID })
    driver.line(IDLE('cancelled'))
    driver.intent({ type: 'prompt', session: SID, key: key('n'), parts: text('n') })
    expect(driver.view.open[SID]?.queueHeld).toBe(false)
    expect(driver.last('session/prompt')?.params?.['idempotencyKey']).toBe('n')
    driver.line(RUNNING)
    driver.line(IDLE())
    expect(driver.last('session/prompt')?.params?.['idempotencyKey']).toBe('b')
  })

  test('taking the last prompt out of a held queue ends the hold', () => {
    const driver = queued('b')
    driver.intent({ type: 'cancel', session: SID })
    driver.line(IDLE('cancelled'))
    driver.intent({ type: 'queue.remove', session: SID, key: key('b') })
    expect(driver.view.open[SID]?.queueHeld).toBe(false)
  })
})

describe('sent now', () => {
  test('goes first and stops the running turn, and the queue goes on after it', () => {
    const driver = queued('b', 'c')
    driver.intent({ type: 'queue.now', session: SID, key: key('c') })
    expect(queueOf(driver)).toEqual(['c', 'b'])
    expect(driver.count('session/cancel')).toBe(1)
    driver.line(IDLE('cancelled'))
    expect(driver.view.open[SID]?.queueHeld).toBe(false)
    expect(driver.last('session/prompt')?.params?.['idempotencyKey']).toBe('c')
    driver.line(RUNNING)
    driver.line(IDLE())
    expect(driver.last('session/prompt')?.params?.['idempotencyKey']).toBe('b')
  })

  test('with no turn running, it is sent at once from a held queue', () => {
    const driver = queued('b', 'c')
    driver.intent({ type: 'cancel', session: SID })
    driver.line(IDLE('cancelled'))
    driver.intent({ type: 'queue.now', session: SID, key: key('c') })
    expect(driver.last('session/prompt')?.params?.['idempotencyKey']).toBe('c')
    expect(queueOf(driver)).toEqual(['b'])
    expect(driver.count('session/cancel')).toBe(1)
  })

  test('a key not in the queue does nothing', () => {
    const driver = queued('b')
    driver.intent({ type: 'queue.now', session: SID, key: key('zz') })
    expect(driver.count('session/cancel')).toBe(0)
    expect(queueOf(driver)).toEqual(['b'])
  })
})

const file = (path: string) => ({ kind: 'file' as const, path, lines: null })

describe('merged', () => {
  test("every queued prompt becomes one in the first one's place: words in order, files once", () => {
    const driver = opened()
    driver.intent({ type: 'prompt', session: SID, key: key('a'), parts: text('a') })
    driver.line(RUNNING)
    const parts = [
      [...text('first'), file('/w/x.ts')],
      [...text(' second '), file('/w/x.ts'), file('/w/y.ts')],
      text('third'),
    ]
    parts.forEach((each, index) => {
      driver.intent({ type: 'prompt', session: SID, key: key(`q${index}`), parts: each })
    })
    driver.intent({ type: 'queue.merge', session: SID })
    const queue = driver.view.open[SID]?.queue ?? []
    expect(queueOf(driver)).toEqual(['q0'])
    expect(plain(queue[0]?.parts)).toEqual([
      { kind: 'text', text: 'first\n\nsecond\n\nthird' },
      file('/w/x.ts'),
      file('/w/y.ts'),
    ])
    expect(driver.count('session/cancel')).toBe(0)
  })

  test('one queued prompt, or none, stays as it is', () => {
    const driver = queued('b')
    driver.intent({ type: 'queue.merge', session: SID })
    expect(queueOf(driver)).toEqual(['b'])
    expect(plain(driver.view.open[SID]?.queue[0]?.parts)).toEqual(text('b'))
  })
})
