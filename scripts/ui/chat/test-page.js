//! The release bundle in a page like the embedded WebView: the same page kit and ACP v2 frames.
//! The chat's page tests share it; it is not a test of its own.
import { expect } from 'bun:test'
import { Window } from 'happy-dom'
import { hello, idle, said } from './test-acp'

const source = (path) => Bun.file(new URL(path, import.meta.url)).text()

export async function page(use) {
  const window = new Window({ settings: {
    disableJavaScriptEvaluation: false, disableCSSFileLoading: true, disableJavaScriptFileLoading: true,
  } })
  const document = window.document
  const errors = []
  window.addEventListener('error', (event) => errors.push(event.error ?? event.message))
  const sent = []
  const actions = []
  window.ipc = { postMessage(text) {
    if (text.startsWith('k{')) sent.push(JSON.parse(text.slice(1)))
    actions.push(text)
  } }
  // A file search waits 80 ms for typing to pause; `flush(100)` lets it go out.
  const flush = async (ms = 12) => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    if (errors.length) throw errors[0]
  }
  function reply(method, result) {
    const request = sent.findLast((message) => message.method === method)
    expect(request).toBeDefined()
    window.A('recv', { jsonrpc: '2.0', id: request.id, result })
  }
  function fail(method, error) {
    const request = sent.findLast((message) => message.method === method)
    expect(request).toBeDefined()
    window.A('recv', { jsonrpc: '2.0', id: request.id, error })
  }
  function update(sessionUpdate, body = {}, sessionId = 'fresh') {
    window.A('recv', { jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: said(sessionUpdate, body) } })
  }
  /** A notification of localixd's. */
  function note(method, params) {
    window.A('recv', { jsonrpc: '2.0', method, params })
  }
  /** The prompt is in, the session runs, then its turn ends with `stopReason` and `usage`. */
  function finish(stopReason, usage, sessionId = 'fresh') {
    reply('session/prompt', { messageId: 'u1' })
    update('state_update', { state: 'running' }, sessionId)
    window.A('recv', { jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: idle(stopReason, usage) } })
  }
  const select = (selector) => {
    const element = document.querySelector(selector)
    expect(element, selector).not.toBeNull()
    return element
  }
  const type = (node, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value)
    node.setSelectionRange(value.length, value.length)
    node.dispatchEvent(new window.Event('input', { bubbles: true }))
  }
  const key = (node, value) => node.dispatchEvent(new window.KeyboardEvent('keydown',
    { key: value, bubbles: true, cancelable: true }))
  try {
    document.body.innerHTML = '<div id="chat"></div>'
    const scripts = await Promise.all(['../../../src/page/kit.js', '../../../src/page/across.js',
      '../../../src/acp/chat.bundle.js'].map(source))
    window.eval(scripts.join(''))
    await flush()
    await use({ window, document, sent, actions, flush, reply, fail, update, note, finish, select, type, key })
  } finally {
    await window.happyDOM.close()
  }
}

/** A linked page with a fresh session that offers `configOptions`. */
export async function ready({ window, flush, reply }, configOptions) {
  window.A('begun', { folder: '/demo', version: 'test' })
  reply('initialize', hello())
  await flush()
  reply('session/new', { sessionId: 'fresh', configOptions })
  await flush()
}
export const prompts = (sent) => sent.filter((call) => call.method === 'session/prompt')
  .map((call) => call.params.prompt[0].text)
