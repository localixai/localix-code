/**
 * The turn every connection waits for after an answer, on a platform whose turn is a
 * `MessageChannel` (a browser, a webview): one channel for all of them. A port with a listener
 * lives as long as the page, so a channel made per connection is one port kept for good by every
 * connection a page ever opened and closed.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { connect } from '../src/index.js'
import { fakeDaemon, recordedInitializeAnswer } from './fake.js'

const client = { name: 'sdk-test', version: '0' }
const handlers = {
  'session/request_permission': async () => ({ outcome: { outcome: 'cancelled' as const } }),
}

type Port = { onmessage: (() => void) | null; postMessage: (message: undefined) => void }
const platform = globalThis as unknown as Record<string, unknown>
const kept = { setImmediate: platform['setImmediate'], MessageChannel: platform['MessageChannel'] }
let made = 0

beforeEach(() => {
  made = 0
  // A browser's globals: no `setImmediate`, and a `MessageChannel` that counts what it makes. Its
  // message comes a whole turn later, as a port's does, so a turn kept past this test still is one.
  const later = kept.setImmediate as (run: () => void) => void
  platform['setImmediate'] = undefined
  platform['MessageChannel'] = class {
    readonly port1: Port = { onmessage: null, postMessage: () => {} }
    readonly port2: Port = {
      onmessage: null,
      postMessage: () => later(() => this.port1.onmessage?.()),
    }
    constructor() {
      made += 1
    }
  }
})

afterEach(() => {
  platform['setImmediate'] = kept.setImmediate
  platform['MessageChannel'] = kept.MessageChannel
})

test('connections opened and closed one after another share one MessageChannel', async () => {
  for (let at = 0; at < 3; at += 1) {
    const daemon = fakeDaemon((method) =>
      method === 'initialize'
        ? { result: recordedInitializeAnswer() }
        : { result: { sessions: [] } },
    )
    const conn = await connect({ transport: daemon.transport, client, handlers })
    await conn.acp.request('session/list', {})
    conn.close()
  }
  expect(made).toBeLessThanOrEqual(1)
})
