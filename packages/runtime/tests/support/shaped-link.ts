/**
 * A connection to a computer as a link of some rate and length carries it, on a drawn clock: one
 * queue down, as a bottleneck has, half the round trip each way, and a computer that serves a file
 * by localixd's rules (`docs/channels.md`): a byte stream sent as far as it is granted, a slice as a
 * message of the `acp` channel with its credit. A test reads over it what the page reads over a
 * network, whatever else the machine it runs on does.
 */
import type { Request } from '../../src/daemon-files.ts'
import type { StreamLink } from '../../src/files/link.ts'

interface Event {
  readonly at: number
  readonly order: number
  readonly run: () => void
}

/** A clock that goes from event to event, the promises of each settled before the next. */
export class Clock {
  now = 0
  private readonly heap: Event[] = []
  private order = 0

  at(at: number, run: () => void): void {
    this.order += 1
    const { heap } = this
    heap.push({ at: Math.max(at, this.now), order: this.order, run })
    for (let i = heap.length - 1; i > 0;) {
      const up = (i - 1) >> 1
      if (this.before(up, i)) break
      this.swap(up, i)
      i = up
    }
  }

  async run(until: number): Promise<void> {
    for (;;) {
      const next = this.heap[0]
      if (next === undefined || next.at > until) break
      this.take()
      this.now = next.at
      next.run()
      for (let turn = 0; turn < 6; turn += 1) await Promise.resolve()
    }
    this.now = until
  }

  private take(): void {
    const { heap } = this
    this.swap(0, heap.length - 1)
    heap.pop()
    for (let i = 0; ;) {
      const [left, right] = [2 * i + 1, 2 * i + 2]
      let first = i
      if (left < heap.length && this.before(left, first)) first = left
      if (right < heap.length && this.before(right, first)) first = right
      if (first === i) return
      this.swap(i, first)
      i = first
    }
  }

  private before(a: number, b: number): boolean {
    const [one, other] = [this.heap[a], this.heap[b]]
    if (one === undefined || other === undefined) return true
    return one.at < other.at || (one.at === other.at && one.order < other.order)
  }

  private swap(a: number, b: number): void {
    const [one, other] = [this.heap[a], this.heap[b]]
    if (one === undefined || other === undefined) return
    this.heap[a] = other
    this.heap[b] = one
  }
}

/** What a link is, at each moment of the clock (ms). */
export interface Shape {
  /** Mbit/s. */
  readonly rate: (now: number) => number
  /** The round trip, ms. */
  readonly trip: (now: number) => number
  /** How long the computer's disk takes to open the file, ms, by how many times it was asked. */
  readonly disk?: (opens: number) => number
}

const RECORD = 65_519
const FRAME = 16_384
const STARTS = 262_144
/** What a record and its frames add on the wire. */
const HEAD = 40

type File = { size: number; modified: number }

/** The link itself: one queue down, half the round trip each way, and what was asked and sent. */
function wireOf(clock: Clock, shape: Shape) {
  let free = 0
  const said = { opens: 0, slices: 0, down: 0, streams: [] as object[], acp: STARTS }
  return {
    clock,
    said,
    disk: (opens: number, run: () => void): void =>
      clock.at(clock.now + (shape.disk?.(opens) ?? 0), run),
    down: (bytes: number, run: () => void): void => {
      const now = clock.now
      free = Math.max(now, free) + (bytes * 8) / (shape.rate(now) * 1000)
      said.down += bytes
      clock.at(free + shape.trip(now) / 2, run)
    },
    up: (run: () => void): void => clock.at(clock.now + shape.trip(clock.now) / 2, run),
    /** How long a message sent now waits in the link behind what stands there, ms. */
    wait: () => Math.max(0, free - clock.now),
  }
}

type Wire = ReturnType<typeof wireOf>

/** The service `files`: the bytes asked for, sent as far as they are granted. */
const filesOf =
  (wire: Wire, file: File): StreamLink['open'] =>
  (_service, params, heard) => {
    const { offset, length, window } = params as {
      offset: number
      length?: number
      window: number
    }
    wire.said.streams.push(params)
    const end = Math.min(file.size, length === undefined ? Infinity : offset + length)
    const at = { credit: window, next: offset, open: false, over: false }
    const record = (from: number, bytes: number): void => {
      if (at.over) return
      for (let part = 0; part < bytes; part += FRAME)
        if (!at.over) heard.bytes(bytesAt(from + part, Math.min(FRAME, bytes - part)))
      if (from + bytes === end && !at.over) heard.done()
    }
    const send = (): void => {
      if (!at.open || at.over) return
      if (offset >= end) wire.down(HEAD, () => at.over || heard.done())
      while (at.credit > 0 && at.next < end) {
        const [from, bytes] = [at.next, Math.min(at.credit, RECORD, end - at.next)]
        at.credit -= bytes
        at.next += bytes
        wire.down(bytes + HEAD, () => record(from, bytes))
      }
    }
    wire.up(() =>
      wire.disk(wire.said.opens, () => {
        const { size, modified } = file
        const answer = new TextEncoder().encode(JSON.stringify({ size, modified }))
        wire.down(HEAD, () => at.over || heard.accepted(answer))
        at.open = true
        send()
      }),
    )
    wire.said.opens += 1
    return {
      send: () => undefined,
      end: () => undefined,
      grant: (bytes) => wire.up(() => ((at.credit += bytes), send())),
      close: () => {
        at.over = true
      },
    }
  }

/** The `acp` channel: whole messages in order, as its credit lets them go. */
function messagesOf(wire: Wire) {
  const messages: { left: number; readonly whole: () => void }[] = []
  let [credit, taken] = [STARTS, 0]
  const came = (bytes: number): void => {
    taken += bytes
    const grant = taken
    if (grant < STARTS / 4) return
    taken = 0
    wire.up(() => give(grant))
  }
  const answer = (): void => {
    for (let [message] = messages; message !== undefined && credit > 0; [message] = messages) {
      const { left, whole } = message
      const bytes = Math.min(credit, RECORD, left)
      credit -= bytes
      message.left -= bytes
      const last = message.left === 0
      if (last) messages.shift()
      wire.down(bytes + HEAD, () => {
        came(bytes)
        if (last) whole()
      })
    }
  }
  const give = (bytes: number): void => {
    credit += bytes
    answer()
  }
  return {
    send: (left: number, whole: () => void): void => {
      messages.push({ left, whole })
      answer()
    },
    widen: (bytes: number): void => {
      wire.said.acp += bytes
      if (bytes > 0) wire.up(() => give(bytes))
      else taken += bytes
    },
  }
}

/** `files/read` of a slice, answered on the `acp` channel. */
const slicesOf = (wire: Wire, file: File, send: ReturnType<typeof messagesOf>['send']): Request =>
  ((_method: string, params: { offset: number; length: number }) =>
    new Promise((resolve) => {
      wire.up(() =>
        wire.disk(wire.said.slices, () => {
          const { size, modified } = file
          const bytes = Math.max(0, Math.min(params.length, size - params.offset))
          const data = Buffer.from(bytesAt(params.offset, bytes)).toString('base64')
          // As it is on the link: deflated, base64 costs a fiftieth more than the bytes.
          send(Math.ceil(bytes * 1.02) + 120, () => resolve({ data, size, modified }))
        }),
      )
      wire.said.slices += 1
    })) as unknown as Request

export function shapedLink(clock: Clock, shape: Shape, file: File) {
  const wire = wireOf(clock, shape)
  const messages = messagesOf(wire)
  const streams: StreamLink = {
    ping: () => new Promise((answered) => wire.up(() => wire.down(HEAD, answered))),
    widen: messages.widen,
    open: filesOf(wire, file),
  }
  const request = slicesOf(wire, file, messages.send)
  return { streams, request, said: wire.said, file, wait: wire.wait }
}

/** The file's bytes: each says where it is. */
const bytesAt = (from: number, count: number): Uint8Array => {
  const bytes = new Uint8Array(count)
  for (let at = 0; at < count; at += 1) bytes[at] = byteOf(from + at)
  return bytes
}

export const byteOf = (at: number): number => (at + (at >> 8) + (at >> 16)) & 255
