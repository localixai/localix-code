/**
 * The core's daemon port over a loopback socket: a connection that could not be made is an `exited` with its
 * words; one made is `spawned`, and its end is `exited` after the SDK's connection settled, clean
 * (a handover) or not; an older connection's end is not the core's concern.
 */
import { describe, expect, test } from 'bun:test'
import type { HostEvent } from '@localix-code/core'
import type { Transport, TransportListener } from '@localix-ai/localixd-sdk'

import { daemonPort } from '../src/loopback/port.ts'

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

function fakeTransport(): Transport & { readonly end: (reason: unknown) => void } {
  let heard: TransportListener | null = null
  return {
    send: () => undefined,
    start: (listener) => {
      heard = listener
    },
    close: () => heard?.end({ clean: true, words: 'closed' }),
    end: (reason) => heard?.end(reason),
  }
}

/** A port whose `open` starts the transport and settles when the test says so. */
function setup(connect: () => Promise<Transport>) {
  const events: HostEvent[] = []
  const opens: (() => void)[] = []
  const port = daemonPort({
    feed: (event) => void events.push(event),
    connect,
    open: (transport) => {
      transport.start({ message: () => undefined, value: () => undefined, end: () => undefined })
      return new Promise((resolve) => void opens.push(resolve))
    },
    chance: () => 0.25,
  })
  return { events, opens, port }
}

describe('daemonPort', () => {
  test('a connection that could not be made is an exit with its words', async () => {
    const { events, port } = setup(() => Promise.reject(new Error('Nothing answered')))
    await port.start()
    expect(events).toEqual([{ kind: 'exited', code: 1, signal: null, stderr: 'Nothing answered' }])
  })

  test('a socket that ends uncleanly exits with code 1 once the connection settled', async () => {
    const transport = fakeTransport()
    const { events, opens, port } = setup(() => Promise.resolve(transport))
    await port.start()
    expect(events).toEqual([{ kind: 'spawned' }])
    transport.end({ clean: false, words: 'the socket closed (1006)' })
    await settled()
    expect(events).toHaveLength(1)
    opens[0]?.()
    await settled()
    expect(events[1]).toEqual({
      kind: 'exited',
      code: 1,
      signal: null,
      stderr: 'the socket closed (1006)',
    })
  })

  test('stop closes the socket, which reads as a clean end', async () => {
    const transport = fakeTransport()
    const { events, opens, port } = setup(() => Promise.resolve(transport))
    await port.start()
    await port.stop()
    opens[0]?.()
    await settled()
    expect(events.at(-1)).toEqual({ kind: 'exited', code: 0, signal: null, stderr: '' })
  })

  test('a newer start silences the older connection', async () => {
    const older = fakeTransport()
    const newer = fakeTransport()
    const made = [older, newer]
    const { events, opens, port } = setup(() => Promise.resolve(made.shift() ?? newer))
    await port.start()
    await port.start()
    for (const open of opens) open()
    await settled()
    expect(events).toEqual([{ kind: 'spawned' }, { kind: 'spawned' }])
  })

  test('a relay connection says why it ended, with the draw for its wait', async () => {
    const transport = fakeTransport()
    const { events, opens, port } = setup(() => Promise.resolve(transport))
    await port.start()
    transport.end({ kind: 'transient', detail: 'closed 1006', retryAfter: 3 })
    opens[0]?.()
    await settled()
    expect(events.at(-1)).toEqual({
      kind: 'exited',
      code: 1,
      signal: null,
      stderr: 'closed 1006',
      ended: { kind: 'transient', retryAfter: 3, chance: 0.25 },
    })
  })

  test('an end of a kind no one knows is a plain unclean end', async () => {
    const transport = fakeTransport()
    const { events, opens, port } = setup(() => Promise.resolve(transport))
    await port.start()
    transport.end({ kind: 'weather', detail: 'rain', retryAfter: null })
    opens[0]?.()
    await settled()
    expect(events.at(-1)).toEqual({ kind: 'exited', code: 1, signal: null, stderr: '' })
  })
})

describe('daemonPort lifecycle', () => {
  test('dispose silences the active connection so teardown never feeds a handover exit', async () => {
    const transport = fakeTransport()
    const { events, opens, port } = setup(() => Promise.resolve(transport))
    await port.start()
    await port.dispose()
    opens[0]?.()
    await settled()
    expect(events).toEqual([{ kind: 'spawned' }])
  })

  test('onExited runs deterministically after exited is fed to the core', async () => {
    const transport = fakeTransport()
    const order: string[] = []
    const opens: (() => void)[] = []
    const port = daemonPort({
      feed: (event) => void order.push(`feed:${event.kind}`),
      connect: () => Promise.resolve(transport),
      open: (t) => {
        t.start({ message: () => undefined, value: () => undefined, end: () => undefined })
        return new Promise((resolve) => void opens.push(resolve))
      },
      onExited: () => void order.push('onExited'),
    })
    await port.start()
    transport.end({ kind: 'authentication', detail: 'expired', retryAfter: null })
    opens[0]?.()
    await settled()
    expect(order).toEqual(['feed:spawned', 'feed:exited', 'onExited'])
  })

  test('stopped as it delivers what came before its end, it still tells the end', async () => {
    const transport = fakeTransport()
    const { events, opens, port } = setup(() => Promise.resolve(transport))
    await port.start()
    transport.end({ clean: false, words: 'gone' })
    await port.stop()
    opens[0]?.()
    await settled()
    expect(events.map((event) => event.kind)).toEqual(['spawned', 'exited'])
  })
})
