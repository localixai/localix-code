/**
 * The person's Chrome in a chat's `window` tool, beside the window's own pages: offered (its
 * `browser` field and words in the schema) only while Chrome is offered; `open` with
 * `browser: "chrome"` and every action on a `c:` key forwarded to Chrome with the chat and the
 * extension's own keys, its answer said back in the window's keys; the listing shows that chat's
 * Chrome tabs after its own; a call for Chrome while it is not offered, or not reachable, is
 * refused with the reason and never done in another browser.
 */
import { describe, expect, test } from 'bun:test'

import type { ChromeBrowser, WindowDocs, WindowHands } from '../src/index.ts'
import { daemonWindow, standIn } from '../src/index.ts'

type Input = Readonly<Record<string, unknown>>

const DOCS: WindowDocs = {
  tabs: () => [],
  terminalOf: () => null,
  fileOf: () => null,
  openFile: (_chat, path) => `f:${path}`,
  openTerminal: (_chat, id) => `t:${id}`,
  close: () => undefined,
}

/** Hands of the window's pages that say what reached them. */
const hands = (heard: string[]): WindowHands => ({
  kinds: ['browser'],
  description: 'Pages too.',
  fields: { url: { type: 'string', description: 'browser: an address.' } },
  owns: (key) => key !== null && key.startsWith('p:'),
  tabs: () => [{ key: 'p:a', kind: 'browser, internal', shown: true, detail: 'Shop — shop.test' }],
  acts: Object.fromEntries(
    ['open', 'interact', 'screenshot', 'close', 'steps', 'guide'].map((action) => [
      action,
      async (input: Input) => {
        heard.push(`pages ${action} ${JSON.stringify(input)}`)
        return `pages ${action}`
      },
    ]),
  ),
})

function rig(chromeOn = true, reachable = true) {
  const heard: string[] = []
  const state = { on: chromeOn }
  const chrome: ChromeBrowser = {
    offered: () => state.on,
    call: async (chat, name, input) => {
      if (!state.on) throw new Error('The person has not allowed agents to use Chrome.')
      if (!reachable) throw new Error('Chrome is not connected.')
      heard.push(`chrome ${chat} ${name} ${JSON.stringify(input)}`)
      if (input['action'] === 'list')
        return { text: 'Open:\nw1 (browser): Docs (docs.test), yours\nVersion 3.', isError: false }
      if (input['action'] === 'screenshot')
        return {
          text: 'w1: Screenshot',
          isError: false,
          images: [{ data: 'AA', mimeType: 'image/jpeg' }],
        }
      if (input['tab'] === 'w9') return { text: 'there is no browser tab `w9`', isError: true }
      return { text: 'w1 (browser): Opened https://docs.test.', isError: false }
    },
  }
  const tools = daemonWindow({
    request: standIn(async () => ({})),
    docs: DOCS,
    folder: () => '/w',
    allowed: () => true,
    hands: () => hands(heard),
    chrome,
  })
  const call = (input: Input) => tools('chat-1').call('window', input)
  const schema = () => JSON.stringify(tools('chat-1').list()[0])
  return { heard, call, schema, state }
}

describe("the person's Chrome in a chat's window", () => {
  test('offered, the tool takes `browser` and says what Chrome is for', () => {
    const { schema, state } = rig()
    const field = '"browser":{"type":"string"'
    expect(schema()).toContain(field)
    expect(schema()).toContain('c:w1')
    state.on = false
    expect(schema()).not.toContain(field)
    expect(schema()).not.toContain('Chrome')
  })

  test("open in Chrome goes there with the chat's scope, said in the window's keys", async () => {
    const { heard, call } = rig()
    const out = await call({ action: 'open', browser: 'chrome', url: 'docs.test' })
    expect(out).toEqual({ text: 'c:w1 (browser): Opened https://docs.test.', isError: false })
    expect(heard).toEqual(['chrome chat-1 window {"action":"open","url":"docs.test"}'])
  })

  test('every action on a `c:` key is Chrome’s; the pages keep theirs', async () => {
    const { heard, call } = rig()
    await call({ action: 'interact', tab: 'c:w1', click: 'e2' })
    await call({ action: 'close', tabs: ['c:w1', 'c:w2'] })
    await call({
      action: 'steps',
      steps: [{ action: 'interact', tab: 'c:w1', read: true }, 'wait Saved'],
    })
    await call({ action: 'interact', tab: 'p:a', click: 'e2' })
    await call({ action: 'open', url: 'shop.test' })
    const shot = await call({ action: 'screenshot', tab: 'c:w1' })
    expect(shot.images).toEqual([{ data: 'AA', mimeType: 'image/jpeg' }])
    expect(heard).toEqual([
      'chrome chat-1 window {"action":"interact","tab":"w1","click":"e2"}',
      'chrome chat-1 window {"action":"close","tabs":["w1","w2"]}',
      'chrome chat-1 window {"action":"steps","steps":[{"action":"interact","tab":"w1","read":true},"wait Saved"]}',
      'pages interact {"action":"interact","tab":"p:a","click":"e2"}',
      'pages open {"action":"open","url":"shop.test"}',
      'chrome chat-1 window {"action":"screenshot","tab":"w1"}',
    ])
  })

  test("Chrome's own error is the agent's error", async () => {
    const out = await rig().call({ action: 'interact', tab: 'c:w9' })
    expect(out).toEqual({ text: 'there is no browser tab `c:w9`', isError: true })
  })

  test("the listing shows the chat's Chrome tabs after its pages", async () => {
    const { text } = await rig().call({ action: 'list' })
    expect(text).toContain('p:a (browser, internal) [shown]: Shop — shop.test')
    expect(text).toContain('Chrome:\nc:w1 (browser): Docs (docs.test), yours')
    expect(text).not.toContain('Version 3.')
    expect(text.indexOf('p:a')).toBeLessThan(text.indexOf('c:w1'))
  })

  test('off or unreachable, a call for Chrome is refused with why, never done elsewhere', async () => {
    const off = rig(false)
    const refused = await off.call({ action: 'open', browser: 'chrome', url: 'docs.test' })
    expect(refused).toEqual({
      text: 'The person has not allowed agents to use Chrome.',
      isError: true,
    })
    expect((await off.call({ action: 'interact', tab: 'c:w1' })).isError).toBe(true)
    expect(off.heard).toEqual([])
    expect((await off.call({ action: 'list' })).text).not.toContain('Chrome')
    const away = rig(true, false)
    expect(await away.call({ action: 'open', browser: 'chrome', url: 'docs.test' })).toEqual({
      text: 'Chrome is not connected.',
      isError: true,
    })
    expect((await away.call({ action: 'list' })).text).toContain('Chrome: Chrome is not connected.')
    expect(away.heard).toEqual([])
  })

  test('a browser that is neither is refused', async () => {
    const out = await rig().call({ action: 'open', browser: 'safari', url: 'docs.test' })
    expect(out.isError).toBe(true)
    expect(out.text).toContain('`browser` is internal or chrome')
  })
})
