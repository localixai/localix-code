/**
 * A queued prompt taken back to edit, which fills the field only once localixd took it out, and the
 * queue merged into one message; both from the prompts whole, though localixd tells them light.
 */
import { describe, expect, test } from 'bun:test'

import { plain, SID } from './support/driver.ts'
import { back, chat, key, queued, queueOf, text, write } from './support/queued.ts'

describe('taken back to edit', () => {
  test('fills the field only once localixd says it took it out', () => {
    const { driver, daemon } = queued('b')
    driver.intent({ type: 'queue.edit', session: SID, key: key('b') })
    expect(back(driver)).toEqual([])
    daemon.run()
    expect(back(driver)).toEqual([
      { type: 'insert', parts: text('b'), into: SID, back: { said: null } },
    ])
    expect(queueOf(driver)).toEqual([])
  })

  test('one that went meanwhile, or another device took, stays out of the field', () => {
    for (const state of ['sent', 'sending', 'removed']) {
      const { driver } = queued('b')
      driver.intent({ type: 'queue.edit', session: SID, key: key('b') })
      driver.answer('_ai.localix/queue/remove', { removed: false, state })
      expect(back(driver)).toEqual([])
    }
  })

  test('one told light is read whole first', () => {
    const { driver, daemon } = queued('b')
    const long = 'x'.repeat(5000)
    daemon.whole.set('b', [{ type: 'text', text: long }])
    daemon.prompts = daemon.prompts.map((each) => ({ ...each, left: 904 }))
    daemon.tell()
    driver.intent({ type: 'queue.edit', session: SID, key: key('b') })
    expect(driver.count('_ai.localix/queue/remove')).toBe(0)
    daemon.run()
    expect(back(driver)).toEqual([
      { type: 'insert', parts: text(long), into: SID, back: { said: null } },
    ])
  })

  test('when the connection drops before the answer, its words come back once, never lost', () => {
    const { driver, daemon } = queued('b')
    driver.intent({ type: 'queue.edit', session: SID, key: key('b') })
    daemon.run(true)
    expect(back(driver)).toEqual([])
    daemon.drop()
    expect(back(driver)).toEqual([
      { type: 'insert', parts: text('b'), into: SID, back: { said: null } },
    ])
    daemon.drop()
    expect(back(driver)).toHaveLength(1)
  })

  test('a prompt with gathered context cannot be edited', () => {
    const { driver, daemon } = queued()
    const context = {
      kind: 'context',
      source: 'problems',
      label: 'P',
      text: 'e',
      ref: null,
    } as const
    write(driver, 'b', [...text('why?'), context])
    daemon.run()
    expect(chat(driver).queue[0]?.editable).toBe(false)
  })
})

const file = (path: string) => ({ kind: 'file' as const, path, lines: null })

describe('merged', () => {
  test("every waiting prompt becomes one in the first one's place: words in order, files once", () => {
    const { driver, daemon } = queued()
    const parts = [
      [...text('first'), file('/w/x.ts')],
      [...text(' second '), file('/w/x.ts'), file('/w/y.ts')],
      text('third'),
    ]
    for (const [index, each] of parts.entries()) write(driver, `q${index}`, each)
    daemon.run()
    driver.intent({ type: 'queue.merge', session: SID, key: key('m') })
    expect(driver.last('_ai.localix/queue/put')?.params?.['instead']).toEqual(['q0', 'q1', 'q2'])
    daemon.run()
    expect(queueOf(driver)).toEqual(['m'])
    expect(plain(chat(driver).queue[0]?.parts)).toEqual([
      ...text('first\n\nsecond\n\nthird'),
      file('/w/x.ts'),
      file('/w/y.ts'),
    ])
  })

  test('a snippet keeps its text to itself: only what the person typed is joined', () => {
    const { driver, daemon } = queued()
    const at = { start: 1, end: 2 }
    const snippet = {
      kind: 'snippet' as const,
      path: '/w/x.ts',
      lines: at,
      text: 'code',
      label: 'x',
    }
    write(driver, 'q0', [snippet])
    write(driver, 'q1', text('why?'))
    daemon.run()
    driver.intent({ type: 'queue.merge', session: SID, key: key('m') })
    daemon.run()
    expect(plain(chat(driver).queue[0]?.parts)).toMatchObject([
      ...text('why?'),
      { kind: 'snippet', text: 'code' },
    ])
  })

  test('one told light is read whole first; one that went meanwhile leaves the queue as it is', () => {
    const { driver, daemon } = queued('b', 'c')
    daemon.whole.set(
      'c',
      text('long and whole').map((part) => ({ type: 'text', text: part.text })),
    )
    daemon.prompts = daemon.prompts.map((each) => (each.key === 'c' ? { ...each, left: 9 } : each))
    daemon.tell()
    driver.intent({ type: 'queue.merge', session: SID, key: key('m') })
    daemon.run()
    expect(plain(chat(driver).queue[0]?.parts)).toEqual(text('b\n\nlong and whole'))
    write(driver, 'd')
    daemon.run()
    driver.intent({ type: 'queue.merge', session: SID, key: key('m2') })
    daemon.idle()
    expect(plain(chat(driver).items.at(-1))).toMatchObject({
      level: 'error',
      text: 'The messages were not merged: it waits no more',
    })
    expect(queueOf(driver)).toEqual(['d'])
  })

  test('one waiting prompt, or one that may have been sent, is not merged', () => {
    const { driver, daemon } = queued('b')
    driver.intent({ type: 'queue.merge', session: SID, key: key('m') })
    daemon.prompts = [...daemon.prompts, { key: 'x', prompt: [], at: 2, state: 'unsure' }]
    daemon.tell()
    driver.intent({ type: 'queue.merge', session: SID, key: key('m') })
    daemon.run()
    expect(queueOf(driver)).toEqual(['b', 'x'])
  })
})
