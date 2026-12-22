/**
 * The page's machines, one host each by account and machine: the same pair gives the same host,
 * the network reaches every host, a fresh token only its account's, and signing out of one
 * account closes its hosts and none of the other's.
 */
import { expect, test } from 'bun:test'

import type { Scope } from '@localix-code/transport-relay'

import { Machines } from '../src/host/machines.ts'
import type { MachineClient } from '../src/host/relay-host.ts'

const scope = (account: string): Scope => [
  'https://issuer.test',
  account,
  'wss://relay.test',
  'localix-web',
]

function fakeHost() {
  const heard: string[] = []
  let closed = 0
  const host = {
    hostEvent: (event: { kind: string; online?: boolean }) =>
      heard.push(event.kind === 'network' ? `network:${String(event.online)}` : event.kind),
    close: () => {
      closed += 1
      return Promise.resolve()
    },
  } as unknown as MachineClient
  return { host, heard, closed: () => closed }
}

test('one host per account and machine, each hearing only what is its own', async () => {
  const machines = new Machines()
  const [a1, a2, b1] = [fakeHost(), fakeHost(), fakeHost()]
  expect(machines.host(scope('ann'), 'm1', () => a1.host)).toBe(a1.host)
  expect(machines.host(scope('ann'), 'm1', () => fakeHost().host)).toBe(a1.host)
  machines.host(scope('ann'), 'm2', () => a2.host)
  machines.host(scope('bob'), 'm1', () => b1.host)

  machines.network(false)
  machines.tokenRefreshed(scope('ann'))
  expect(a1.heard).toEqual(['network:false', 'token'])
  expect(a2.heard).toEqual(['network:false', 'token'])
  expect(b1.heard).toEqual(['network:false'])

  await machines.signedOut(scope('ann'))
  expect([a1.closed(), a2.closed(), b1.closed()]).toEqual([1, 1, 0])
  const again = fakeHost()
  expect(machines.host(scope('ann'), 'm1', () => again.host)).toBe(again.host)
})

test('a host of no account (a machine reached without one) hears the network and no token', () => {
  const machines = new Machines()
  const own = fakeHost()
  const ann = fakeHost()
  expect(machines.host(null, 'm1', () => own.host)).toBe(own.host)
  expect(machines.host(null, 'm1', () => fakeHost().host)).toBe(own.host)
  machines.host(scope('ann'), 'm1', () => ann.host)

  machines.network(true)
  machines.tokenRefreshed(scope('ann'))
  expect(own.heard).toEqual(['network:true'])
  expect(ann.heard).toEqual(['network:true', 'token'])
})
