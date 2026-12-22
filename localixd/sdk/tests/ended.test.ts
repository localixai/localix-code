/**
 * What a transport of Node's hands over around its start and its end: what came before the
 * connection listened is handed over in order and the end after it, the first reason is told
 * once, whether it came before the start, during it or later, and nothing is taken after it.
 */
import { expect, test } from 'bun:test'

import { Inbox } from '../src/node/ended.js'
import type { TransportEnd } from '../src/node/ended.js'

const exit = (code: number): TransportEnd => ({ kind: 'exit', code, signal: null })

/** A listener that notes what it is told, `heard` run at each message. */
function listening(heard: (text: string) => void = () => {}) {
  const seen: unknown[] = []
  const message = (text: string): void => {
    seen.push(text)
    heard(text)
  }
  return { seen, message, value: () => {}, end: (reason: unknown) => void seen.push(reason) }
}

test('what came before the start is handed over in order, then the end, once', () => {
  const inbox = new Inbox()
  inbox.message('one')
  inbox.message('two')
  inbox.end(exit(1))
  inbox.message('late')
  inbox.end(exit(2))
  const listener = listening()
  inbox.start(listener)
  inbox.message('later')
  inbox.end(exit(3))
  expect(listener.seen).toEqual(['one', 'two', exit(1)])
})

test('an end that comes as the start hands over is told at once, and once', () => {
  const inbox = new Inbox()
  inbox.message('one')
  inbox.message('two')
  const listener = listening((text) => {
    if (text === 'one') inbox.end(exit(1))
  })
  inbox.start(listener)
  inbox.end(exit(2))
  expect(listener.seen).toEqual(['one', exit(1), 'two'])
})

test('after the start each message is handed over as it comes, until the end', () => {
  const inbox = new Inbox()
  const listener = listening()
  inbox.start(listener)
  inbox.message('one')
  inbox.end(exit(0))
  inbox.message('late')
  expect(listener.seen).toEqual(['one', exit(0)])
})
