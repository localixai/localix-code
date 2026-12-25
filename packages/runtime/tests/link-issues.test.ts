/**
 * What the connection could not take is a line in the host's log (`link.ts`, `issue`): each kind the
 * SDK names has its words, a notification of a daemon newer than this client among them.
 */
import { expect, test } from 'bun:test'

import type { TransportListener } from '@localix-ai/localixd-sdk'
import { LOCALIX_PROTOCOL } from '@localix-ai/localixd-sdk'

import { DaemonLink } from '../src/link.ts'

const GREETING = {
  protocolVersion: 2,
  info: { name: 'localixd', version: '0.1.2' },
  capabilities: { _meta: { 'ai.localix/protocol': LOCALIX_PROTOCOL } },
  _meta: { 'ai.localix/daemon': { version: '0.1.2', protocol: LOCALIX_PROTOCOL, harnesses: [] } },
}

test('a notification of a newer daemon is left with a line in the log', async () => {
  const { promise: warned, resolve } = Promise.withResolvers<string>()
  const log = { debug: () => {}, info: () => {}, warn: resolve, error: () => {} }
  const link = new DaemonLink({ feed: () => {}, log, client: { name: 'test', version: '0.0.0' } })
  let listener: TransportListener | null = null
  let greeted: unknown
  void link.open({
    start: (given) => {
      listener = given
    },
    send: (text) => {
      greeted = (JSON.parse(text) as { readonly id?: unknown }).id
    },
    close: () => {},
  })
  const say = (message: object): void =>
    listener?.message(JSON.stringify({ jsonrpc: '2.0', ...message }))
  say({ id: greeted, result: GREETING })
  say({ method: '_ai.localix/of/tomorrow', params: {} })
  expect(await warned).toBe(
    'a _ai.localix/of/tomorrow from localixd is not known here: it may be newer',
  )
})
