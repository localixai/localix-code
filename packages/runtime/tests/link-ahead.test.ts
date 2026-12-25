/**
 * What the core asks for the connection about to open (`link.ts`, `AHEAD`): a chat read again goes
 * right behind `initialize`, before its answer; anything else asked with no connection is dropped,
 * as its moment is the core's to choose. The answers are fed after `connected`.
 */
import { expect, test } from 'bun:test'

import type { HostEvent } from '@localix-code/core'
import type { TransportListener } from '@localix-ai/localixd-sdk'
import { LOCALIX_PROTOCOL } from '@localix-ai/localixd-sdk'

import { DaemonLink } from '../src/link.ts'

const GREETING = {
  protocolVersion: 2,
  info: { name: 'localixd', version: '0.1.2' },
  capabilities: { _meta: { 'ai.localix/protocol': LOCALIX_PROTOCOL } },
  _meta: { 'ai.localix/daemon': { version: '0.1.2', protocol: LOCALIX_PROTOCOL, harnesses: [] } },
}
const quiet = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} }

test('a chat asked for as the connection opens goes right behind initialize', async () => {
  const events: HostEvent[] = []
  const written: { readonly id?: unknown; readonly method?: string }[] = []
  let listener: TransportListener | null = null
  const { promise: answered, resolve } = Promise.withResolvers<void>()
  const link = new DaemonLink({
    feed: (event) => {
      events.push(event)
      if (event.kind === 'result') resolve()
    },
    log: quiet,
    client: { name: 'test', version: '0.0.0' },
  })
  const chat = { sessionId: '6f1c2a9e', cwd: '/w', mcpServers: [] }
  link.call({ kind: 'call', call: 3, method: 'session/resume', params: chat })
  link.call({ kind: 'call', call: 4, method: 'session/list', params: {} })
  void link.open({
    start: (given) => {
      listener = given
    },
    send: (text) => void written.push(JSON.parse(text) as { readonly method?: string }),
    close: () => {},
  })
  expect(written.map((each) => each.method)).toEqual(['initialize', 'session/resume'])
  const say = (id: unknown, result: object): void =>
    listener?.message(JSON.stringify({ jsonrpc: '2.0', id, result }))
  say(written[0]?.id, GREETING)
  say(written[1]?.id, { configOptions: [] })
  await answered
  expect(events.map((event) => event.kind)).toEqual(['connected', 'result'])
  expect(events[1]).toMatchObject({ call: 3 })
})
