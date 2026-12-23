/**
 * The connection to localixd as Chrome starts it, over a fake port: it settles on the hello, then
 * carries lines as pieces both ways; a host Chrome cannot find, may not start, or that ends before
 * its hello rejects with the kind of problem the panel shows a way out for.
 */
import { describe, expect, test } from 'bun:test'

import type { NativePort } from '../src/native/port.ts'
import { NativeProblem, openNative, problemOf } from '../src/native/port.ts'

function fakePort(): {
  readonly port: NativePort
  readonly sent: unknown[]
  readonly say: (message: unknown) => void
  readonly drop: () => void
  readonly dropped: () => boolean
} {
  const heard: ((message: unknown) => void)[] = []
  const ended: (() => void)[] = []
  const sent: unknown[] = []
  let disconnected = false
  return {
    port: {
      postMessage: (message) => sent.push(message),
      disconnect: () => {
        disconnected = true
      },
      onMessage: { addListener: (listen) => heard.push(listen) },
      onDisconnect: { addListener: (listen) => ended.push(listen) },
    },
    sent,
    say: (message) => {
      for (const listen of heard) listen(message)
    },
    drop: () => {
      for (const listen of ended) listen()
    },
    dropped: () => disconnected,
  }
}

const HELLO = { hello: { home: '/Users/me', chats: '/Users/me/.localix/chrome', version: '0.7.0' } }

describe('openNative', () => {
  test('settles on the hello and carries lines as pieces both ways', async () => {
    const fake = fakePort()
    const opening = openNative({ connect: () => fake.port, lastError: () => undefined })
    fake.say(HELLO)
    const { hello, transport } = await opening
    expect(hello).toEqual({
      home: '/Users/me',
      chats: '/Users/me/.localix/chrome',
      version: '0.7.0',
    })
    fake.say({ text: '{"a":', more: true })
    fake.say({ text: '1}', more: false })
    const lines: string[] = []
    transport.start({
      message: (text) => lines.push(text),
      value: () => undefined,
      end: () => undefined,
    })
    expect(lines).toEqual(['{"a":1}'])
    transport.send('{"b":2}')
    expect(fake.sent).toEqual([{ text: '{"b":2}', more: false }])
  })

  test('a host Chrome cannot find is missing', async () => {
    const fake = fakePort()
    const opening = openNative({
      connect: () => fake.port,
      lastError: () => 'Specified native messaging host not found.',
    })
    fake.drop()
    const problem = await opening.catch((error: unknown) => error)
    expect(problem).toBeInstanceOf(NativeProblem)
    expect((problem as NativeProblem).problem).toBe('missing')
  })

  test('what is no hello ends it', async () => {
    const fake = fakePort()
    const opening = openNative({ connect: () => fake.port, lastError: () => undefined })
    fake.say({ text: 'x', more: false })
    expect(((await opening.catch((error: unknown) => error)) as NativeProblem).problem).toBe(
      'ended',
    )
    expect(fake.dropped()).toBe(true)
  })

  test('the end after the hello reaches the listener once', async () => {
    const fake = fakePort()
    const opening = openNative({
      connect: () => fake.port,
      lastError: () => 'Native host has exited.',
    })
    fake.say(HELLO)
    const { transport } = await opening
    const ends: unknown[] = []
    transport.start({
      message: () => undefined,
      value: () => undefined,
      end: (why) => ends.push(why),
    })
    fake.drop()
    fake.drop()
    expect(ends).toHaveLength(1)
  })
})

describe('problemOf', () => {
  test('reads Chrome words', () => {
    expect(problemOf('Specified native messaging host not found.')).toBe('missing')
    expect(problemOf('Access to the specified native messaging host is forbidden.')).toBe(
      'forbidden',
    )
    expect(problemOf('Native host has exited.')).toBe('ended')
    expect(problemOf(undefined)).toBe('ended')
  })
})
