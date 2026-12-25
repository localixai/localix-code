/**
 * The plugin's chat with nobody at localixd's port: it is tried again as the person comes back to
 * the plugin, and no more once the chat is closed.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import type { PluginPort } from '../src/page/plugin-port.ts'
import { openChat } from '../src/page/chat.ts'

const real = { WebSocket: globalThis.WebSocket, window: globalThis.window }
let tried = 0
let page: EventTarget & { readonly document: EventTarget & { visibilityState: string } }

/** A port nobody listens on. */
class Refused extends EventTarget {
  constructor() {
    super()
    tried += 1
    queueMicrotask(() => this.dispatchEvent(new Event('close')))
  }
  close(): void {}
}

beforeEach(() => {
  tried = 0
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  page = Object.assign(new EventTarget(), { document })
  Object.assign(globalThis, { WebSocket: Refused, window: page })
})
afterEach(() => void Object.assign(globalThis, real))

const turns = async () => {
  for (let turn = 0; turn < 20; turn++) await Bun.sleep(0)
}

const plugin: PluginPort = {
  post: () => undefined,
  ask: () => new Promise(() => undefined),
  hear: () => () => undefined,
}

test('localixd is looked for again as the person comes back to the plugin', async () => {
  const chat = openChat({
    plugin,
    address: 'ws://127.0.0.1:7787/v1/local',
    pairing: { machine: '', own: { public: '', secret: '' } },
    kept: { pairing: null, folder: null, page: null },
    draws: true,
    refused: () => undefined,
  })
  await turns()
  expect(tried).toBe(1)
  // A press in the plugin's frame, then Figma's tab shown again: neither waits for the next try.
  page.dispatchEvent(new Event('focus'))
  await turns()
  expect(tried).toBe(2)
  page.document.dispatchEvent(new Event('visibilitychange'))
  await turns()
  expect(tried).toBe(3)
  chat.close()
  page.dispatchEvent(new Event('focus'))
  await turns()
  expect(tried).toBe(3)
})
