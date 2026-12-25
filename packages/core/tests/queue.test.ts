/**
 * The chat's queue as this client shows it: localixd's, told whole, and changed only by asking. A
 * prompt goes there every time; one that goes at once is shown as sent, one that waits in the
 * queue, and never in both. A stop holds the queue by localixd's word; writing again goes first
 * and lets it go on.
 */
import { describe, expect, test } from 'bun:test'

import { DaemonQueue } from './support/daemon-queue.ts'
import { plain, SID } from './support/driver.ts'
import { PAGE_RESULT, update } from './support/fixtures.ts'
import {
  back,
  chat,
  key,
  opened,
  queued,
  queueOf,
  said,
  statesOf,
  text,
  write,
} from './support/queued.ts'

describe('a prompt', () => {
  test('goes to the queue with its key, shown as sent when nothing is before it', () => {
    const driver = opened()
    const daemon = new DaemonQueue(driver)
    write(driver, 'a')
    expect(driver.last('_ai.localix/queue/put')?.params).toEqual({
      sessionId: SID,
      key: 'a',
      prompt: [{ type: 'text', text: 'a' }],
    })
    expect(said(driver)).toEqual(['a sent'])
    expect(queueOf(driver)).toEqual([])
    daemon.run()
    expect(said(driver)).toEqual(['a confirmed'])
    expect(queueOf(driver)).toEqual([])
  })

  test('written while a turn runs waits as localixd says, and goes with no word from here', () => {
    const { driver, daemon } = queued()
    write(driver, 'b')
    expect(statesOf(driver)).toEqual(['putting'])
    daemon.run()
    expect(statesOf(driver)).toEqual(['waiting'])
    const calls = driver.sent().length
    daemon.idle()
    expect(driver.sent()).toHaveLength(calls)
    expect(daemon.sent).toEqual(['a', 'b'])
    expect(said(driver)).toEqual(['a confirmed', 'b confirmed'])
    expect(queueOf(driver)).toEqual([])
  })

  test('shown as sent that waits after all moves into the queue: another device was first', () => {
    const driver = opened()
    const daemon = new DaemonQueue(driver)
    daemon.turn = true
    write(driver, 'a')
    expect(said(driver)).toEqual(['a sent'])
    daemon.run()
    expect(said(driver)).toEqual([])
    expect(queueOf(driver)).toEqual(['a'])
  })

  test('localixd does not take comes back into the field with why, and is shown nowhere', () => {
    const { driver } = queued()
    write(driver, 'b')
    const reason = 'at most 32 prompts wait in one chat: send or remove one first'
    driver.fail('_ai.localix/queue/put', -32602, 'Invalid params', { reason })
    expect(back(driver)).toEqual([
      {
        type: 'insert',
        parts: text('b'),
        into: SID,
        back: { said: `The message was not sent: ${reason}` },
      },
    ])
    expect(queueOf(driver)).toEqual([])
  })
})

describe('a prompt of another device, told without its pictures', () => {
  test('on its way is shown as sent here too, and its echo makes it whole', () => {
    const { driver, daemon } = queued()
    const image = { type: 'image', mimeType: 'image/png', data: 'AAAA' }
    const light = [
      { type: 'text', text: 'look' },
      { ...image, data: '' },
    ]
    daemon.whole.set('p', [{ type: 'text', text: 'look' }, image])
    daemon.prompts = [{ key: 'p', prompt: light, at: 1, state: 'waiting', left: 4 }]
    daemon.tell()
    expect(queueOf(driver)).toEqual(['p'])
    daemon.turn = false
    daemon.prompts = daemon.prompts.map((each) => ({ ...each, state: 'sending' }))
    daemon.tell()
    expect(said(driver)).toEqual(['a confirmed', 'p sent'])
    expect(plain(chat(driver).items.at(-1))).toMatchObject({ parts: text('look') })
    daemon.idle()
    expect(said(driver)).toEqual(['a confirmed', 'p confirmed'])
    expect(plain(chat(driver).items.at(-1))).toMatchObject({
      parts: [...text('look'), { kind: 'image', mime: 'image/png', data: 'AAAA', name: null }],
    })
  })

  test('is made whole by an echo that comes a block at a time, and stays one message', () => {
    const { driver, daemon } = queued()
    daemon.idle()
    const image = { type: 'image', mimeType: 'image/png', data: '' }
    const words = { type: 'text', text: 'look' }
    daemon.prompts = [{ key: 'p', prompt: [words, image], at: 1, state: 'sending', left: 4 }]
    daemon.tell()
    for (const content of [words, { ...image, data: 'AAAA' }]) {
      const by = { 'ai.localix/prompt': { idempotencyKey: 'p' } }
      const chunk = { sessionUpdate: 'user_message_chunk', messageId: 'm-p', content }
      driver.line(update({ ...chunk, _meta: by }))
    }
    expect(said(driver)).toEqual(['a confirmed', 'p confirmed'])
    expect(plain(chat(driver).items.at(-1))).toMatchObject({
      parts: [...text('look'), { kind: 'image', mime: 'image/png', data: 'AAAA', name: null }],
    })
  })
})

describe('held and resumed', () => {
  test('a stop holds the queue by localixd’s word, and Resume asks it to go on', () => {
    const { driver, daemon } = queued('b', 'c')
    driver.intent({ type: 'cancel', session: SID })
    daemon.run().idle('cancelled')
    expect(chat(driver).queueHeld).toBe('cancelled')
    expect(daemon.sent).toEqual(['a'])
    driver.intent({ type: 'queue.resume', session: SID })
    daemon.run()
    expect(chat(driver).queueHeld).toBeNull()
    expect(daemon.sent).toEqual(['a', 'b'])
    expect(queueOf(driver)).toEqual(['c'])
  })

  test('after a failed turn and after a restart it says which', () => {
    const { driver, daemon } = queued('b')
    daemon.idle('error')
    expect(chat(driver).queueHeld).toBe('error')
    daemon.drop('restarted')
    expect(chat(driver).queueHeld).toBe('restarted')
    expect(queueOf(driver)).toEqual(['b'])
  })

  test('a prompt its agent does not take waits again, and the chat says why once', () => {
    const driver = opened()
    const daemon = new DaemonQueue(driver)
    write(driver, 'a')
    const error = { code: -32603, message: 'Internal error' }
    const refuses = () => {
      daemon.prompts = [
        { key: 'a', prompt: [{ type: 'text', text: 'a' }], at: 1, state: 'waiting' },
      ]
      daemon.held = { reason: 'error', error }
      daemon.tell()
    }
    driver.answer('_ai.localix/queue/put', { state: 'sending' })
    expect(said(driver)).toEqual(['a sent'])
    refuses()
    refuses()
    expect(said(driver)).toEqual([])
    expect(queueOf(driver)).toEqual(['a'])
    const notices = chat(driver).items.filter((item) => 'level' in item)
    expect(notices).toHaveLength(1)
    expect(notices[0]).toMatchObject({ level: 'error', retry: null })
    expect(driver.of('refused')).toEqual([
      { kind: 'refused', method: 'session/prompt', code: -32603 },
    ])
  })
})

describe('a message written over a queue that stands', () => {
  test('goes first and lets the queue go on, once held or while the turn stops', () => {
    for (const early of [true, false]) {
      const { driver, daemon } = queued('b')
      driver.intent({ type: 'cancel', session: SID })
      daemon.run()
      if (early) write(driver, 'n')
      daemon.run().idle('cancelled')
      if (!early) {
        write(driver, 'n')
        expect(said(driver)).toEqual(['a confirmed', 'n sent'])
      }
      daemon.run()
      expect(daemon.sent).toEqual(['a', 'n'])
      expect(chat(driver).queueHeld).toBeNull()
      daemon.idle()
      expect(daemon.sent).toEqual(['a', 'n', 'b'])
    }
  })

  test('two messages written while it stands: neither stops the turn of the other', () => {
    const { driver, daemon } = queued('b')
    driver.intent({ type: 'cancel', session: SID })
    daemon.run().idle('cancelled')
    write(driver, 'n')
    write(driver, 'm')
    daemon.run()
    expect(driver.count('_ai.localix/queue/now')).toBe(0)
    expect(daemon.sent).toEqual(['a', 'n'])
    expect(queueOf(driver)).toEqual(['b', 'm'])
    // The turn that runs is `n`'s own, and its end lets the rest go.
    daemon.idle()
    expect(daemon.sent).toEqual(['a', 'n', 'b'])
  })

  test('a message written over it while another client’s turn runs waits for that turn', () => {
    const { driver, daemon } = queued('b')
    driver.intent({ type: 'cancel', session: SID })
    daemon.run().idle('cancelled')
    daemon.turn = true
    driver.line(update({ sessionUpdate: 'state_update', state: 'running' }))
    write(driver, 'n')
    daemon.run()
    expect(driver.count('_ai.localix/queue/now')).toBe(0)
    expect(daemon.sent).toEqual(['a'])
    expect(queueOf(driver)).toEqual(['n', 'b'])
    daemon.idle()
    expect(daemon.sent).toEqual(['a', 'n'])
  })
})

describe('changed by asking', () => {
  test('sent now: localixd puts it first and stops the turn, and this client cancels nothing', () => {
    const { driver, daemon } = queued('b', 'c')
    driver.intent({ type: 'queue.now', session: SID, key: key('c') })
    daemon.run()
    expect(queueOf(driver)).toEqual(['c', 'b'])
    expect(driver.count('session/cancel')).toBe(0)
  })

  test('taken out: the row goes when localixd says so', () => {
    const { driver, daemon } = queued('b')
    driver.intent({ type: 'queue.remove', session: SID, key: key('b') })
    expect(queueOf(driver)).toEqual(['b'])
    daemon.run()
    expect(queueOf(driver)).toEqual([])
  })

  test('every client shows what another changed', () => {
    const { driver, daemon } = queued('b')
    daemon.prompts = [...daemon.prompts, { key: 'x', prompt: [], at: 2, state: 'unsure' }]
    daemon.tell()
    expect(queueOf(driver)).toEqual(['b', 'x'])
    expect(statesOf(driver)).toEqual(['waiting', 'unsure'])
  })
})

describe('a connection that drops', () => {
  test('a prompt whose answer did not come is put again under its key, and goes once', () => {
    for (const arrived of [true, false]) {
      const { driver, daemon } = queued()
      write(driver, 'b')
      if (arrived) daemon.run(true)
      daemon.drop()
      expect(daemon.keys).toEqual(['b'])
      expect(queueOf(driver)).toEqual(['b'])
      daemon.idle()
      expect(daemon.sent).toEqual(['a', 'b'])
      expect(said(driver)).toEqual(['a confirmed', 'b confirmed'])
    }
  })

  test('one shown as sent stays so until localixd says otherwise', () => {
    const driver = opened()
    const daemon = new DaemonQueue(driver)
    write(driver, 'a')
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    expect(said(driver)).toEqual(['a sent'])
    daemon.drop()
    expect(daemon.sent).toEqual(['a'])
    expect(said(driver)).toEqual(['a confirmed'])
  })

  test('one on its way keeps its place through a page that takes the place of the chat', () => {
    const driver = opened()
    write(driver, 'a')
    const reason = { sessionId: SID, reason: 'behind' }
    driver.line({ jsonrpc: '2.0', method: '_ai.localix/session/gap', params: reason })
    driver.answer('session/resume', PAGE_RESULT)
    expect(said(driver)).toEqual(['a sent'])
    expect(queueOf(driver)).toEqual([])
  })

  test('its message is in the chat once when a page that takes the place of the chat holds it', () => {
    for (const how of ['behind', 'restarted'] as const) {
      const driver = opened()
      const daemon = new DaemonQueue(driver)
      write(driver, 'a')
      expect(said(driver)).toEqual(['a sent'])
      daemon.run(true).drop(how)
      expect(daemon.sent).toEqual(['a'])
      expect(said(driver)).toEqual(['m-a confirmed'])
      expect(plain(chat(driver).items.at(-1))).toMatchObject({ kind: 'user', parts: text('a') })
      expect(queueOf(driver)).toEqual([])
    }
  })
})
