/**
 * The machine's ports over one connection (localixd `docs/channels.md`, "Ports"), against the
 * machine's own side of the channels: a port asked for before the connection stands opens with it,
 * its bytes in order; both ends' ends make one close; a refusal says its code; what the device has
 * not used is not granted back; the connection's end ends every port, and none opens after.
 */
import { describe, expect, test } from 'bun:test'

import { webCrypto } from '../src/browser/webcrypto.ts'
import { Dialled, INITIAL_WINDOW, Session } from '../src/channels/index.ts'
import { PORT_LOST, Ports } from '../src/channels/ports.ts'
import { utf8 } from '../src/protocol/bytes.ts'

const said = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

/** A device's ports and the machine they are of, every record passed as soon as it is written. */
async function joined() {
  const { dialled, payload } = await Dialled.open(webCrypto, new Uint8Array(0), utf8('{}'))
  const machine = new Session('machine')
  machine.receive(payload)
  machine.accept(1, new Uint8Array(0), 'interactive')
  dialled.answered(machine.nextRecord() ?? new Uint8Array(0))
  const ports = new Ports()
  const events: ReturnType<Session['receive']> = []
  const flush = () => {
    for (let r = dialled.nextRecord(); r; r = dialled.nextRecord())
      events.push(...machine.receive(r))
    ports.sent()
  }
  const answer = async () => {
    for (let r = machine.nextRecord(); r; r = machine.nextRecord())
      for (const one of await dialled.receive(r)) ports.hear(one)
    flush()
  }
  return { ports, machine, events, answer, attach: () => ports.attach(dialled, flush) }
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

describe('the ports of a machine', () => {
  test('one asked for before the connection stands opens with it, and closes once', async () => {
    const { ports, machine, events, answer, attach } = await joined()
    const { log, heard } = hearing()
    const port = ports.open(5394, heard)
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

  test('a refusal says its code, and a port let go is reset at the machine', async () => {
    const { ports, machine, events, answer, attach } = await joined()
    attach()
    const refused = hearing()
    ports.open(1, refused.heard)
    machine.reject(3, 502, 'nothing answers on the port')
    await answer()
    expect(refused.log).toEqual(['closed 502'])
    const kept = hearing()
    ports.open(2, kept.heard).close()
    expect(events.at(-1)).toMatchObject({ kind: 'closed', id: 5 })
    expect(kept.log).toEqual([])
  })

  test('the machine sends no more than the device used', async () => {
    const { ports, machine, answer, attach } = await joined()
    attach()
    const { log, taken, heard } = hearing()
    ports.open(3000, heard)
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

  test('the end of the connection ends every port, and none opens after', async () => {
    const { ports, attach } = await joined()
    attach()
    const [first, late] = [hearing(), hearing()]
    ports.open(3000, first.heard)
    expect([ports.standing, ports.ended]).toEqual([true, false])
    ports.drop()
    ports.open(3000, late.heard)
    await Promise.resolve()
    expect([ports.standing, ports.ended]).toEqual([false, true])
    expect([first.log, late.log]).toEqual([
      [`closed ${String(PORT_LOST)}`],
      [`closed ${String(PORT_LOST)}`],
    ])
  })
})
