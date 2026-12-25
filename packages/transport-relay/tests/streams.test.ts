/**
 * The byte streams over one connection (localixd `docs/channels.md`, "Ports", "Files"), against the
 * machine's own side of the channels: one asked for before the connection stands opens with it, its
 * bytes in order; both ends' ends make one close; a refusal says its code; what the device has not
 * used is not granted back, and what it grants beyond that comes; a round trip is measured by a
 * ping alone in its record; the connection's end ends every stream, and none opens after.
 */
import { describe, expect, test } from 'bun:test'

import { webCrypto } from '../src/browser/webcrypto.ts'
import { Dialled, INITIAL_WINDOW, readFrame, Session } from '../src/channels/index.ts'
import { STREAM_LOST, Streams } from '../src/channels/streams.ts'
import { utf8 } from '../src/protocol/bytes.ts'

const said = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

/** A device's streams and the machine they are to, every record passed as soon as it is written. */
async function joined() {
  const { dialled, payload } = await Dialled.open(webCrypto, new Uint8Array(0), utf8('{}'))
  const machine = new Session('machine')
  machine.receive(payload)
  machine.accept(1, new Uint8Array(0), 'interactive')
  dialled.answered(machine.nextRecord() ?? new Uint8Array(0))
  const streams = new Streams()
  const events: ReturnType<Session['receive']> = []
  const records: Uint8Array[] = []
  const flush = () => {
    for (let r = dialled.nextRecord(); r; r = dialled.nextRecord()) {
      records.push(r)
      events.push(...machine.receive(r))
    }
    streams.sent()
  }
  const answer = async () => {
    for (let r = machine.nextRecord(); r; r = machine.nextRecord())
      for (const one of await dialled.receive(r)) streams.hear(one)
    flush()
  }
  const attach = () => streams.attach(dialled, flush)
  return { streams, machine, events, answer, attach, records }
}

function hearing() {
  const log: string[] = []
  const taken: (() => void)[] = []
  return {
    log,
    taken,
    heard: {
      bytes: (bytes: Uint8Array, take: () => void) => {
        log.push(said(bytes))
        taken.push(take)
      },
      done: () => void log.push('done'),
      closed: (code: number) => void log.push(`closed ${String(code)}`),
      left: () => undefined,
    },
  }
}

const nothing = () => undefined

describe('the byte streams of a machine', () => {
  test('one asked for before the connection stands opens with it, and closes once', async () => {
    const { streams, machine, events, answer, attach } = await joined()
    const { log, heard } = hearing()
    const port = streams.open('tcp', { port: 5394 }, heard)
    port.send(utf8('GET /'))
    port.send(utf8(' HTTP/1.1'))
    expect(events).toEqual([])
    attach()
    const [opened, ...data] = events
    expect(opened).toMatchObject({ kind: 'opened', service: 'tcp' })
    expect(opened && 'params' in opened ? said(opened.params) : '').toBe('{"port":5394}')
    expect(data.map((one) => ('bytes' in one ? said(one.bytes) : one.kind)).join('')).toBe(
      'GET / HTTP/1.1',
    )
    const id = opened && 'id' in opened ? opened.id : 0
    machine.accept(id, new Uint8Array(0), 'bulk')
    machine.send(id, utf8('200'))
    machine.end(id)
    await answer()
    port.end()
    port.close()
    expect(log).toEqual(['200', 'done', 'closed 0'])
  })

  test('a refusal says its code, and one let go is reset at the machine', async () => {
    const { streams, machine, events, answer, attach } = await joined()
    attach()
    const refused = hearing()
    streams.open('tcp', { port: 1 }, refused.heard)
    machine.reject(3, 502, 'nothing answers on the port')
    await answer()
    expect(refused.log).toEqual(['closed 502'])
    const kept = hearing()
    streams.open('tcp', { port: 2 }, kept.heard).close()
    expect(events.at(-1)).toMatchObject({ kind: 'closed', id: 5 })
    expect(kept.log).toEqual([])
  })

  test('the machine sends no more than the device used', async () => {
    const { streams, machine, answer, attach } = await joined()
    attach()
    const { log, taken, heard } = hearing()
    streams.open('tcp', { port: 3000 }, heard)
    machine.accept(3, new Uint8Array(0), 'bulk')
    machine.send(3, new Uint8Array(INITIAL_WINDOW * 2))
    await answer()
    const got = () => log.reduce((sum, one) => sum + one.length, 0)
    expect(got()).toBe(INITIAL_WINDOW)
    // Room is given back a quarter of the window at a time, so the last of it takes a second round.
    for (let round = 0; round < 2; round += 1) {
      for (const take of taken.splice(0)) take()
      await answer()
    }
    expect(got()).toBe(INITIAL_WINDOW * 2)
  })

  test('the end of the connection ends every stream, and none opens after', async () => {
    const { streams, attach } = await joined()
    attach()
    const [first, late] = [hearing(), hearing()]
    streams.open('tcp', { port: 3000 }, first.heard)
    expect([streams.standing, streams.ended]).toEqual([true, false])
    streams.drop()
    streams.open('tcp', { port: 3000 }, late.heard)
    await Promise.resolve()
    expect([streams.standing, streams.ended]).toEqual([false, true])
    expect([first.log, late.log]).toEqual([
      [`closed ${String(STREAM_LOST)}`],
      [`closed ${String(STREAM_LOST)}`],
    ])
  })
})

describe('a file of a machine', () => {
  test('comes as far as it is granted, with the machine’s answer first', async () => {
    const { streams, machine, events, answer, attach } = await joined()
    const got: string[] = []
    let bytes = 0
    const film = streams.open(
      'files',
      { root: '/films', path: 'a.mp4' },
      {
        accepted: (params) => void got.push(said(params)),
        bytes: (some) => (bytes += some.length),
        done: () => void got.push('done'),
        closed: (code) => void got.push(`closed ${String(code)}`),
      },
    )
    film.end()
    // Granted before the connection stands, it goes with the open.
    film.grant(100_000)
    attach()
    expect(events.map((one) => one.kind)).toEqual(['opened', 'ended'])
    machine.accept(3, utf8('{"size":900000,"modified":1.5}'), 'bulk')
    machine.send(3, new Uint8Array(900_000))
    await answer()
    expect(got).toEqual(['{"size":900000,"modified":1.5}'])
    expect(bytes).toBe(INITIAL_WINDOW + 100_000)
    film.grant(900_000)
    machine.end(3)
    await answer()
    expect(bytes).toBe(900_000)
    expect(got.slice(1)).toEqual(['done', 'closed 0'])
  })

  test('a round trip is measured by a ping alone in its record, before what it lets go', async () => {
    const { streams, answer, attach, records } = await joined()
    attach()
    // An answer to somebody else's ping measures nothing here.
    streams.hear({ kind: 'pong', bytes: new Uint8Array(8) })
    const film = streams.open('files', {}, { bytes: nothing, done: nothing, closed: nothing })
    records.splice(0)
    let back = 0
    const [first, second] = [streams.ping(), streams.ping()].map((asked) =>
      asked.then(() => (back += 1)),
    )
    film.grant(5)
    const frames = records.map((record) => readFrame(record))
    expect(frames.map(({ frame }) => frame.kind)).toEqual(['ping', 'ping', 'credit'])
    expect(frames.every(({ rest }) => rest.length === 0)).toBe(true)
    expect(back).toBe(0)
    await answer()
    await Promise.all([first, second])
    expect(back).toBe(2)
  })
})
