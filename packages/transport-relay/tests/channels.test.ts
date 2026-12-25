/**
 * Channels as the page speaks them (localixd `docs/channels.md`), held to the daemon's vectors
 * (`crates/channels/tests/fixtures/vectors.json`, read from there, never copied): every frame is
 * written as its hex and read back as itself, every refused shape is refused; two sessions pass
 * records with every byte arriving once and in order, credit holding a receiver that does not
 * take; the `acp` channel a page opens carries its first message in message 1 and messages of any
 * size both ways.
 */
import { describe, expect, test } from 'bun:test'

import vectors from '../../../localixd/crates/channels/tests/fixtures/vectors.json' with { type: 'json' }

import { webCrypto } from '../src/browser/webcrypto.ts'
import {
  Dialled,
  INITIAL_WINDOW,
  MessageReader,
  Session,
  readFrame,
  writeFrame,
  writeMessage,
} from '../src/channels/index.ts'
import type { Frame } from '../src/channels/index.ts'
import { hex, unhex, utf8 } from '../src/protocol/bytes.ts'

const bytes = (text: string) => unhex(text) ?? new Uint8Array(0)

function frameOf(spec: Record<string, unknown>): Frame {
  const [kind, raw] = Object.entries(spec)[0] as [string, Record<string, unknown> | string]
  const f = raw as Record<string, unknown>
  const id = Number(f['id'])
  switch (kind) {
    case 'open':
      return { kind, id, service: String(f['service']), params: utf8(String(f['params'])) }
    case 'accept':
      return { kind, id, params: utf8(String(f['params'])) }
    case 'reject':
    case 'reset':
      return { kind, id, code: Number(f['code']), reason: String(f['reason']) }
    case 'goaway':
      return { kind, code: Number(f['code']), reason: String(f['reason']) }
    case 'data':
      return { kind, id, bytes: bytes(String(f['bytes'])) }
    case 'credit':
      return { kind, id, bytes: Number(f['bytes']) }
    case 'end':
      return { kind, id }
    case 'ping':
    case 'pong':
      return { kind, bytes: bytes(typeof raw === 'string' ? raw : '') }
  }
  throw new Error(`no frame ${kind}`)
}

describe("the daemon's vectors", () => {
  test('every frame is written and read as its vector', () => {
    for (const vector of vectors.frames) {
      const frame = frameOf(vector.frame)
      expect(hex(writeFrame(frame)), vector.name).toBe(vector.hex)
      const read = readFrame(bytes(vector.hex))
      expect(hex(writeFrame(read.frame)), vector.name).toBe(vector.hex)
      expect(read.rest.length).toBe(0)
    }
  })

  test('every refused shape is refused', () => {
    for (const vector of vectors.refused)
      expect(() => readFrame(bytes(vector.hex)), vector.name).toThrow()
  })

  test('every message is its vector', async () => {
    for (const vector of vectors.messages) {
      expect(hex(await writeMessage(webCrypto, bytes(vector.body), vector.deflate))).toBe(
        vector.hex,
      )
      expect(await new MessageReader(webCrypto).take(bytes(vector.hex))).toEqual([
        bytes(vector.body),
      ])
    }
  })
})

/** Moves every record both ways until neither has more: what the machine heard. */
function pump(device: Session, machine: Session) {
  const heard = []
  for (let moved = true; moved;) {
    moved = false
    for (let r = device.nextRecord(); r; r = device.nextRecord(), moved = true)
      heard.push(...machine.receive(r))
    for (let r = machine.nextRecord(); r; r = machine.nextRecord(), moved = true) device.receive(r)
  }
  return heard
}

describe('two sessions', () => {
  test('every byte arrives once and in order, held at the window until taken', () => {
    const [device, machine] = [new Session('device'), new Session('machine')]
    const id = device.open('tcp', new Uint8Array(0), 'bulk')
    const opened = pump(device, machine)
    expect(opened[0]).toMatchObject({ kind: 'opened', id, service: 'tcp' })
    machine.accept(id, new Uint8Array(0), 'bulk')
    const sent = Uint8Array.from({ length: 600_000 }, (_, i) => i % 251)
    device.send(id, sent)
    const got: number[] = []
    for (let round = 0; round < 10 && got.length < sent.length; round += 1) {
      for (const event of pump(device, machine)) {
        if (event.kind !== 'data') continue
        got.push(...event.bytes)
        machine.consumed(id, event.bytes.length)
      }
      if (round === 0) expect(got.length).toBe(INITIAL_WINDOW)
    }
    expect(Uint8Array.from(got)).toEqual(sent)
  })

  test('a window is widened and narrowed again by what is granted back', () => {
    const [device, machine] = [new Session('device'), new Session('machine')]
    const id = device.open('acp', new Uint8Array(0), 'interactive')
    pump(device, machine)
    machine.accept(id, new Uint8Array(0), 'interactive')
    machine.send(id, new Uint8Array(3_000_000))
    /** Every record passed both ways: how many bytes came to the device. */
    const came = () => {
      let got = 0
      for (let moved = true; moved;) {
        moved = false
        for (let r = device.nextRecord(); r; r = device.nextRecord(), moved = true)
          machine.receive(r)
        for (let r = machine.nextRecord(); r; r = machine.nextRecord(), moved = true)
          for (const event of device.receive(r))
            if (event.kind === 'data') got += event.bytes.length
      }
      return got
    }
    expect(came()).toBe(INITIAL_WINDOW)
    device.widen(id, 100_000)
    expect(came()).toBe(100_000)
    // All of it taken, all of it comes again; narrowed, so many fewer.
    device.consumed(id, INITIAL_WINDOW + 100_000)
    expect(came()).toBe(INITIAL_WINDOW + 100_000)
    device.widen(id, -100_000)
    device.consumed(id, INITIAL_WINDOW + 100_000)
    expect(came()).toBe(INITIAL_WINDOW)
    // Wider again before that was held back, nothing is owed and nothing more comes.
    device.widen(id, -50_000)
    device.widen(id, 50_000)
    expect(came()).toBe(0)
  })

  test('an interactive channel goes before a bulk one', () => {
    const [device, machine] = [new Session('device'), new Session('machine')]
    const bulk = device.open('files', new Uint8Array(0), 'bulk')
    const typing = device.open('acp', new Uint8Array(0), 'interactive')
    pump(device, machine)
    device.send(bulk, new Uint8Array(200_000))
    device.send(typing, utf8('k'))
    const record = device.nextRecord() ?? new Uint8Array(0)
    expect(readFrame(record).frame).toEqual({ kind: 'data', id: typing, bytes: utf8('k') })
  })
})

describe('the acp channel a page opens', () => {
  test('message 1 opens it with the first message; large messages pass whole both ways', async () => {
    const { dialled, payload } = await Dialled.open(
      webCrypto,
      new Uint8Array(0),
      utf8('{"method":"initialize"}'),
    )
    const machine = new Session('machine')
    const [opened, early] = machine.receive(payload)
    expect(opened).toMatchObject({ kind: 'opened', id: 1, service: 'acp' })
    expect(early).toMatchObject({ kind: 'data', id: 1 })
    machine.accept(1, utf8('{}'), 'interactive')
    expect(
      new TextDecoder().decode(dialled.answered(machine.nextRecord() ?? new Uint8Array(0))),
    ).toBe('{}')
    const big = Uint8Array.from({ length: 700_000 }, (_, i) => (i * 7) % 256)
    machine.send(1, await writeMessage(webCrypto, big, true))
    const heard = []
    for (let r = machine.nextRecord(); r; r = machine.nextRecord()) {
      heard.push(...(await dialled.receive(r)))
      for (let back = dialled.nextRecord(); back; back = dialled.nextRecord()) machine.receive(back)
    }
    expect(heard).toEqual([{ kind: 'message', body: big }])
  })

  test('a machine of the version before channels is told to update', async () => {
    const { dialled } = await Dialled.open(webCrypto, new Uint8Array(0), utf8('{}'))
    expect(() => dialled.answered(utf8('{"trust":{"seq":0}}'))).toThrow(/update localixd/)
  })
})

describe("the machine's terminals channel", () => {
  test('is accepted at once and its frames reach the client beside the acp channel', async () => {
    const { dialled, payload } = await Dialled.open(
      webCrypto,
      new Uint8Array(0),
      utf8('{"method":"initialize"}'),
    )
    const machine = new Session('machine')
    machine.receive(payload)
    machine.accept(1, new Uint8Array(0), 'interactive')
    dialled.answered(machine.nextRecord() ?? new Uint8Array(0))
    const terminals = machine.open('terminals', new Uint8Array(0), 'interactive')
    machine.send(
      terminals,
      await writeMessage(webCrypto, utf8('{"method":"_ai.localix/terminals/frame"}'), true),
    )
    machine.send(1, await writeMessage(webCrypto, utf8('{"id":1}'), true))
    const heard = []
    for (let r = machine.nextRecord(); r; r = machine.nextRecord())
      heard.push(...(await dialled.receive(r)))
    const texts = heard.map((h) =>
      h.kind === 'message' ? new TextDecoder().decode(h.body) : h.kind,
    )
    expect(texts.toSorted()).toEqual(['{"id":1}', '{"method":"_ai.localix/terminals/frame"}'])
    const answer = dialled.nextRecord()
    expect(answer && readFrame(answer).frame).toMatchObject({ kind: 'accept', id: terminals })
  })
})

/** Carries every record `from` has into `into`, and what each gave. */
const pass = async <T>(
  from: { nextRecord(): Uint8Array | null },
  into: (r: Uint8Array) => T | Promise<T>,
): Promise<T[]> => {
  const out: T[] = []
  for (let r = from.nextRecord(); r; r = from.nextRecord()) out.push(await into(r))
  return out
}

describe('a byte stream to a port of the machine', () => {
  test('is answered, carries bytes both ways with credit, ends; a refusal says why', async () => {
    const { dialled, payload } = await Dialled.open(
      webCrypto,
      new Uint8Array(0),
      utf8('{"method":"initialize"}'),
    )
    const machine = new Session('machine')
    machine.receive(payload)
    machine.accept(1, new Uint8Array(0), 'interactive')
    dialled.answered(machine.nextRecord() ?? new Uint8Array(0))
    const port = dialled.openStream('tcp', utf8('{"port":5173}'))
    const opened = (await pass(dialled, (r) => machine.receive(r))).flat()
    expect(opened).toMatchObject([{ kind: 'opened', id: port, service: 'tcp' }])
    machine.accept(port, new Uint8Array(0), 'bulk')
    dialled.sendBytes(port, utf8('GET /'))
    machine.send(port, utf8('HTTP/1.1 200'))
    machine.end(port)
    const heard = (await pass(machine, (r) => dialled.receive(r))).flat()
    expect(heard.map((h) => h.kind)).toEqual(['accepted', 'bytes', 'done'])
    const said = (await pass(dialled, (r) => machine.receive(r))).flat()
    expect(said).toMatchObject([{ kind: 'data', id: port }])

    const refused = dialled.openStream('tcp', utf8('{"port":1}'))
    machine.receive(dialled.nextRecord() ?? new Uint8Array(0))
    machine.reject(refused, 502, 'nothing answers on the port')
    const closed = (await pass(machine, (r) => dialled.receive(r))).flat()
    expect(closed).toEqual([
      { kind: 'closed', id: refused, code: 502, reason: 'nothing answers on the port' },
    ])
  })
})
