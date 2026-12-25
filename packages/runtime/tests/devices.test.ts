/**
 * The computer's devices as a window reads them: what localixd answers, an older one and a computer
 * without the devices' program each told apart, a refusal as one sentence; and the way to a screen, an
 * address on this computer and a byte stream from elsewhere, whose end says whether it is made again.
 */
import { describe, expect, test } from 'bun:test'
import { RpcError } from '@localix-ai/localixd-sdk'

import { standIn } from '../src/daemon-files.ts'
import { devicesOf } from '../src/devices/devices.ts'
import type { WayEnd } from '../src/devices/way-end.ts'
import type { StreamHeard, StreamLink } from '../src/files/link.ts'
import { HostNotes } from '../src/host-notes.ts'

const PHONE = { id: 'phone', name: 'phone', os: 'ios', state: 'running' }

const answering = (answers: Readonly<Record<string, unknown>>) =>
  standIn((method) => {
    const answer = answers[method.replace('_ai.localix/screens/', '')]
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
  })

const refused = (code: number, reason: string) =>
  new RpcError(code, `Refused: ${reason}`, { reason })

const devices = (answers: Readonly<Record<string, unknown>>) =>
  devicesOf(answering(answers), new HostNotes(), null)

describe('the devices', () => {
  test('are what localixd answers, a state it added since taken as stopped', async () => {
    const list = [PHONE, { ...PHONE, id: 'desk', os: 'linux', state: 'dreaming', image: 'ubuntu' }]
    const read = await devices({ list: { twin: 'here', devices: list } }).list()
    expect(read).toEqual({
      kind: 'here',
      devices: [
        { ...PHONE, state: 'running', image: null },
        { id: 'desk', name: 'phone', os: 'linux', state: 'stopped', image: 'ubuntu' },
      ],
    } as never)
  })

  test('say why there are none', async () => {
    const twin = (said: object) => devices({ list: { devices: [], ...said } }).list()
    expect(await twin({ twin: 'missing', size: 900 })).toEqual({ kind: 'missing', size: 900 })
    expect(await twin({ twin: 'old' })).toEqual({ kind: 'old', size: null })
    expect(await twin({ twin: 'coming', received: 3, size: 9 })).toEqual({
      kind: 'coming',
      received: 3,
      size: 9,
    })
    expect(await twin({ twin: 'unavailable' })).toEqual({ kind: 'unavailable' })
    expect(await devices({ list: refused(-32601, 'screens/list') }).list()).toEqual({
      kind: 'older',
    })
    expect(await devices({ list: refused(-32603, 'twin ended with no answer') }).list()).toEqual({
      kind: 'failed',
      why: 'Twin ended with no answer.',
    })
  })

  test('are made, each by the name the computer gave it, or say why not', async () => {
    expect(await devices({ create: { id: 'iphone-2' } }).create('ios')).toEqual({ id: 'iphone-2' })
    expect(
      await devices({ create: refused(-32600, 'an iOS twin needs Xcode') }).create('ios'),
    ).toEqual({ why: 'An iOS twin needs Xcode.' })
  })

  test('start, stop and are fetched, or say why not', async () => {
    const calls = devices({
      start: {},
      install: refused(-32600, 'twin is not out yet'),
      stop: refused(-32600, 'the disk is full'),
    })
    expect(await calls.start('phone')).toBeNull()
    expect(await calls.stop('phone')).toBe('The disk is full.')
    expect(await calls.install()).toBe('Twin is not out yet.')
  })

  test('are heard of as any client changes them, on the connection in use', () => {
    const notes = new HostNotes()
    const heard: unknown[] = []
    let again = 0
    const stop = devicesOf(answering({}), notes, null).watch(
      (each) => heard.push(each),
      () => (again += 1),
    )
    const tell = notes.handlers(() => true)['_ai.localix/screens/changed'] as (note: object) => void
    tell({ twin: 'missing', devices: [] })
    notes.connected()
    stop()
    tell({ twin: 'missing', devices: [] })
    notes.connected()
    expect(heard).toEqual([{ kind: 'missing', size: null }])
    expect(again).toBe(1)
  })
})

describe('the way to a screen', () => {
  test('is an address on this computer, or why there is none', async () => {
    const url = 'ws://127.0.0.1:5/name'
    expect(await devices({ open: { url } }).way('phone')).toEqual({ address: url })
    expect(await devices({ open: refused(-32600, 'no') }).way('phone')).toEqual({
      none: { over: 'No.' },
    })
    expect(await devices({ open: new Error('closed') }).way('phone')).toEqual({
      none: { lost: true },
    })
  })

  test('is a byte stream from elsewhere, let on as its bytes are taken', async () => {
    const opened: { service: string; params: object; heard: StreamHeard }[] = []
    const said: (string | number)[] = []
    const link: StreamLink = {
      open: (service, params, heard) => {
        opened.push({ service, params, heard })
        return {
          send: (bytes) => said.push(`sent ${bytes.length}`),
          end: () => said.push('end'),
          grant: (bytes) => said.push(bytes),
          close: () => said.push('close'),
        }
      },
      ping: () => Promise.resolve(),
      widen: () => undefined,
    }
    const streams = {
      standing: (then: (link: StreamLink) => void) => {
        then(link)
        return () => undefined
      },
    }
    const way = await devicesOf(answering({}), new HostNotes(), streams).way('phone')
    const ends: WayEnd[] = []
    const got: Uint8Array[] = []
    if (!('stream' in way)) throw new Error('no stream')
    const heard = {
      bytes: (bytes: Uint8Array, taken: () => void) => {
        got.push(bytes)
        taken()
      },
      ended: (end: WayEnd) => void ends.push(end),
    }
    const stream = way.stream(heard)
    expect(opened[0]).toMatchObject({ service: 'screen', params: { device: 'phone' } })
    opened[0]?.heard.bytes(Uint8Array.of(1, 2, 3))
    stream.send(Uint8Array.of(4))
    stream.close()
    expect(got).toEqual([Uint8Array.of(1, 2, 3)])
    expect(said).toEqual([3, 'sent 1', 'close'])
    opened[0]?.heard.closed(0, '')
    opened[0]?.heard.closed(4503, 'the connection ended')
    opened[0]?.heard.closed(502, 'no twin named phone')
    expect(ends).toEqual([{ over: null }, { lost: true }, { over: 'No twin named phone.' }])
  })
})
