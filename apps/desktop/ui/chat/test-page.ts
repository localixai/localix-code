//! The release bundle in a page like the embedded WebView: the same page kit and ACP v2 frames,
//! in a window opened by the pages' shared helper (`../test-page.ts`). The chat's page tests
//! share it; it is not a test of its own.
import { expect } from 'bun:test'
import { open, source, sure, type Page } from '../test-page'
import { hello, idle, said } from './test-acp'

/** A block of a prompt the page sent, as the tests read it. */
export interface SentBlock {
  readonly type: string
  readonly text?: string
  readonly uri?: string
  readonly resource?: { readonly uri?: string; readonly mimeType?: string; readonly text?: string }
}

/** A message the page sent, to localixd (JSON-RPC) or to the host (`llx`), as the tests read it:
 *  the fields they look at, and whatever else the message holds. */
export interface Sent {
  readonly id?: number | string
  readonly method?: string
  readonly params?: {
    readonly sessionId?: string
    readonly prompt?: readonly SentBlock[]
    readonly protocolVersion?: number
    readonly [field: string]: unknown
  }
  readonly result?: unknown
  readonly llx?: string
  /** The paths an `exists` ask names. */
  readonly paths?: readonly string[]
  readonly [field: string]: unknown
}

/** What the chat's page puts on its window: the frame the host calls. */
export interface ChatGlobals {
  A(name: string, data?: unknown, from?: number): void
  /** The window's Find, Find Next and Find Previous (page/find.js). */
  findText(step: 'open' | 'next' | 'previous'): void
}

/** The chat's page in a test, and what a test does with it. */
export interface View {
  readonly window: Page<ChatGlobals>
  readonly document: Document
  /** What the page sent as actions (`k{…}`), parsed. */
  readonly sent: Sent[]
  /** Every text the page posted to the window, in order. */
  readonly actions: string[]
  /** Lets `ms` pass, then fails with the page's first error, if any. */
  readonly flush: (ms?: number) => Promise<void>
  /** localixd answers the last `method` the page asked. */
  readonly reply: (method: string, result: unknown) => void
  /** localixd refuses the last `method` the page asked. */
  readonly fail: (method: string, error: unknown) => void
  /** An update of session `sessionId` of `sessionUpdate`'s kind with `body`. */
  readonly update: (sessionUpdate: string, body?: Record<string, unknown>, sessionId?: string) => void
  /** A notification of localixd's. */
  readonly note: (method: string, params: unknown) => void
  /** The prompt is in, the session runs, then its turn ends with `stopReason` and `usage`. */
  readonly finish: (stopReason?: string, usage?: object, sessionId?: string) => void
  /** The element `selector` names; the test fails where there is none. */
  readonly select: <T extends Element = HTMLElement>(selector: string) => T
  /** Types `value` into a field as a person would: its words, its caret, an input event. */
  readonly type: (node: Element, value: string) => void
  /** Presses key `value` on `node`. */
  readonly key: (node: EventTarget, value: string) => void
}

export async function page(use: (view: View) => Promise<void>) {
  const { window, close } = open<ChatGlobals>()
  const document = window.document
  const errors: unknown[] = []
  window.addEventListener('error', (event) => errors.push(event.error ?? event.message))
  const sent: Sent[] = []
  const actions: string[] = []
  window.ipc = { postMessage(text) {
    if (text.startsWith('k{')) {
      const message: Sent = JSON.parse(text.slice(1))
      sent.push(message)
    }
    actions.push(text)
  } }
  // A file search waits 80 ms for typing to pause; `flush(100)` lets it go out.
  const flush = async (ms = 12) => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    if (errors.length) throw errors[0]
  }
  /** The last request of `method`; the test fails where there is none. */
  const asked = (method: string) => {
    const request = sent.findLast((message) => message.method === method)
    expect(request).toBeDefined()
    return sure(request, method)
  }
  function reply(method: string, result: unknown) {
    window.A('recv', { jsonrpc: '2.0', id: asked(method).id, result })
  }
  function fail(method: string, error: unknown) {
    window.A('recv', { jsonrpc: '2.0', id: asked(method).id, error })
  }
  function update(sessionUpdate: string, body: Record<string, unknown> = {}, sessionId = 'fresh') {
    window.A('recv', { jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: said(sessionUpdate, body) } })
  }
  function note(method: string, params: unknown) {
    window.A('recv', { jsonrpc: '2.0', method, params })
  }
  function finish(stopReason?: string, usage?: object, sessionId = 'fresh') {
    reply('session/prompt', { messageId: 'u1' })
    update('state_update', { state: 'running' }, sessionId)
    window.A('recv', { jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: idle(stopReason, usage) } })
  }
  const select = <T extends Element = HTMLElement>(selector: string): T => {
    const element = document.querySelector<T>(selector)
    expect(element, selector).not.toBeNull()
    return sure(element, selector)
  }
  const type = (node: Element, value: string) => {
    const field = sure(node instanceof window.HTMLTextAreaElement || node instanceof window.HTMLInputElement
      ? node : null, 'a field')
    // The field's own setter, as a person's typing reaches it, so React hears the change.
    const kind: object = Object.getPrototypeOf(field)
    sure(Object.getOwnPropertyDescriptor(kind, 'value')?.set, 'the value setter').call(field, value)
    field.setSelectionRange(value.length, value.length)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  }
  const key = (node: EventTarget, value: string) => node.dispatchEvent(new window.KeyboardEvent('keydown',
    { key: value, bubbles: true, cancelable: true }))
  try {
    // The page as the app serves it (src/acp/page.rs): the find row above the chat's root, and
    // the kit, the row's words and keys, then the chat, as one script.
    document.body.innerHTML = `${await source('page/find.html')}<div id="chat"></div>`
    const scripts = await Promise.all(['page/kit.js', 'page/across.js', 'page/find.js', 'acp/chat.bundle.js'].map(source))
    // The page's script element makes its top-level functions the window's, which a strict
    // eval keeps to itself: the one the window calls (`findText`) is put there as it would be.
    window.eval(`${scripts.join('')};window.findText = findText`)
    await flush()
    await use({ window, document, sent, actions, flush, reply, fail, update, note, finish, select, type, key })
  } finally {
    await close()
  }
}

/** A linked page with a fresh session that offers `configOptions`. */
export async function ready({ window, flush, reply }: Pick<View, 'window' | 'flush' | 'reply'>, configOptions?: unknown) {
  window.A('begun', { folder: '/demo', version: 'test' })
  reply('initialize', hello())
  await flush()
  reply('session/new', { sessionId: 'fresh', configOptions })
  await flush()
}

/** The last message the page sent; the test fails where it sent none. */
export const last = (sent: readonly Sent[]): Sent => sure(sent.at(-1), 'a message sent')

/** The words of each prompt the page sent, in order. */
export const prompts = (sent: readonly Sent[]) => sent.filter((call) => call.method === 'session/prompt')
  .map((call) => call.params?.prompt?.[0]?.text)
