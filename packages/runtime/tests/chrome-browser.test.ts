/**
 * Chrome for the app's agents, as the window tool's `browser: "chrome"` finds it: offered only
 * while Agent access and Allow Agents to Use Chrome are both on, each call scoped to its chat,
 * refused with a reason once either is turned off (nothing is closed behind the person's back),
 * and a Chrome that is not connected told plainly.
 */
import { describe, expect, test } from 'bun:test'

import { CHROME_SCOPE_KEY } from '@localix-code/contracts'

import { standIn } from '../src/daemon-files.ts'
import type { ChromeAccess } from '../src/chrome/chrome-browser.ts'
import { chromeBrowser } from '../src/chrome/chrome-browser.ts'

function setup(access: ChromeAccess, answer?: (method: string, params: unknown) => unknown) {
  const asked: { method: string; params: unknown }[] = []
  const state = { ...access }
  const browser = chromeBrowser({
    request: standIn(async (method, params) => {
      asked.push({ method, params })
      if (answer !== undefined) return answer(method, params)
      return { content: [{ type: 'text', text: 'ok' }], isError: false }
    }),
    access: () => state,
  })
  return { browser, asked, state }
}

/** The message a call was refused with, '' when it was not. */
const refusal = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => '',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

const metaOf = (params: unknown): Readonly<Record<string, string>> =>
  (params as { params: Record<string, Record<string, string>> }).params['_meta'] ?? {}

const on = { agentAccess: true, agentChrome: true }

describe('chromeBrowser: offered and relayed', () => {
  test('is offered only with Agent access and Chrome both on', () => {
    expect(setup(on).browser.offered()).toBe(true)
    expect(setup({ agentAccess: true, agentChrome: false }).browser.offered()).toBe(false)
    expect(setup({ agentAccess: false, agentChrome: true }).browser.offered()).toBe(false)
    expect(setup({ agentAccess: false, agentChrome: false }).browser.offered()).toBe(false)
  })

  test('relays a call to the machine’s browser with its chat’s scope', async () => {
    const { browser, asked } = setup(on)
    const out = await browser.call('chat-a', 'window', { action: 'open', url: 'https://e.com' })
    expect(out).toEqual({ text: 'ok', isError: false })
    expect(asked).toEqual([
      {
        method: '_ai.localix/browser/call',
        params: {
          method: 'tools/call',
          params: {
            name: 'window',
            arguments: { action: 'open', url: 'https://e.com' },
            _meta: { [CHROME_SCOPE_KEY]: 'chat-a' },
          },
        },
      },
    ])
  })

  test('two chats on one connection are two scopes', async () => {
    const { browser, asked } = setup(on)
    await browser.call('chat-a', 'window', {})
    await browser.call('chat-b', 'window', {})
    const scopes = asked.map((one) => metaOf(one.params)[CHROME_SCOPE_KEY])
    expect(scopes).toEqual(['chat-a', 'chat-b'])
  })

  test('gives back a picture and an error as the browser answered them', async () => {
    const { browser } = setup(on, () => ({
      content: [
        { type: 'text', text: 'no such tab' },
        { type: 'image', data: 'AAA', mimeType: 'image/png' },
      ],
      isError: true,
    }))
    expect(await browser.call('c', 'window', {})).toEqual({
      text: 'no such tab',
      isError: true,
      images: [{ data: 'AAA', mimeType: 'image/png' }],
    })
  })
})

describe('chromeBrowser: refused', () => {
  test('refuses with its reason while off, and asks the browser nothing', async () => {
    const chrome = setup({ agentAccess: true, agentChrome: false })
    expect(await refusal(chrome.browser.call('c', 'window', {}))).toMatch(
      /Allow Agents to Use Chrome/,
    )
    const access = setup({ agentAccess: false, agentChrome: true })
    expect(await refusal(access.browser.call('c', 'window', {}))).toMatch(/Agent access/)
    expect(chrome.asked).toEqual([])
    expect(access.asked).toEqual([])
  })

  test('access turned off mid-chat refuses the next call and closes nothing', async () => {
    const { browser, asked, state } = setup(on)
    await browser.call('c', 'window', { action: 'open', url: 'https://e.com' })
    state.agentChrome = false
    expect(await refusal(browser.call('c', 'window', { action: 'list' }))).toMatch(
      /not allowed|Allow/,
    )
    expect(asked).toHaveLength(1)
    state.agentChrome = true
    state.agentAccess = false
    expect(await refusal(browser.call('c', 'window', {}))).toMatch(/Agent access/)
    expect(asked).toHaveLength(1)
    state.agentAccess = true
    expect((await browser.call('c', 'window', {})).isError).toBe(false)
  })

  test('says plainly when Chrome is not connected, and passes other failures on', async () => {
    const gone = setup(on, () => {
      throw Object.assign(new Error('Localix Code for Chrome is not connected'), { code: -32012 })
    })
    expect(await refusal(gone.browser.call('c', 'window', {}))).toMatch(
      /Chrome is not connected.*open Chrome/s,
    )
    const broken = setup(on, () => {
      throw Object.assign(new Error('timed out'), { code: -32603 })
    })
    expect(await refusal(broken.browser.call('c', 'window', {}))).toMatch('timed out')
  })

  test('refuses a chat that makes no scope', async () => {
    const { browser, asked } = setup(on)
    expect(await refusal(browser.call('', 'window', {}))).toMatch(/chat/)
    expect(asked).toEqual([])
  })

  test('an answer that is no MCP result is an error the agent reads', async () => {
    const { browser } = setup(on, () => ({ nothing: true }))
    expect(await browser.call('c', 'window', {})).toMatchObject({ isError: true })
  })
})
