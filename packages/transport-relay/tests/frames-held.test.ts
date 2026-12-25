/**
 * A socket's frames not taken yet are bounded (`framesOf`, TERM-118 E5.5): a browser cannot slow
 * the sender, so a reader that falls too far behind closes its own socket with `4429`, read as a
 * drop that is tried again; what it held is dropped, and nothing after it is taken.
 */
import { expect, test } from 'bun:test'

import { BEHIND_CODE, framesOf } from '../src/browser/relay.ts'
import { closeKind } from '../src/core/failure.ts'

/** A socket the test feeds frames to; it records the close it was asked for. */
class FakeSocket {
  binaryType = 'blob'
  closedWith: number | null = null
  private readonly listeners: Record<string, ((event: unknown) => void)[]> = {}
  addEventListener(kind: string, listen: (event: unknown) => void): void {
    ;(this.listeners[kind] ??= []).push(listen)
  }
  close(code: number): void {
    this.closedWith = code
  }
  hear(data: unknown): void {
    for (const listen of this.listeners['message'] ?? []) listen({ data })
  }
  end(code: number): void {
    for (const listen of this.listeners['close'] ?? []) listen({ code })
  }
}

const bytes = (size: number): ArrayBuffer => new Uint8Array(size).buffer

test('frames under the bound wait for the reader, in order', async () => {
  const socket = new FakeSocket()
  const frames = framesOf(socket as unknown as WebSocket, 100)
  socket.hear(bytes(40))
  socket.hear(bytes(40))
  expect(socket.closedWith).toBeNull()
  expect(((await frames.next()) as Uint8Array).length).toBe(40)
  // What was taken no longer counts: two more fit again.
  socket.hear(bytes(40))
  socket.hear(bytes(20))
  expect(socket.closedWith).toBeNull()
})

test('a reader past the bound ends its socket as a drop, and takes nothing more', async () => {
  const socket = new FakeSocket()
  const frames = framesOf(socket as unknown as WebSocket, 100)
  socket.hear(bytes(60))
  socket.hear(bytes(60))
  expect(socket.closedWith).toBe(BEHIND_CODE)
  expect(closeKind({ code: BEHIND_CODE, reason: '', served: true })).toBe('busy')
  socket.hear(bytes(1))
  expect(await frames.next()).toBeNull()
  socket.end(BEHIND_CODE)
  expect(frames.closed()).toBe(BEHIND_CODE)
})

test('a frame handed straight to a waiting reader is not held', async () => {
  const socket = new FakeSocket()
  const frames = framesOf(socket as unknown as WebSocket, 100)
  for (let i = 0; i < 10; i += 1) {
    const next = frames.next()
    socket.hear(bytes(90))
    expect(((await next) as Uint8Array).length).toBe(90)
  }
  expect(socket.closedWith).toBeNull()
})
