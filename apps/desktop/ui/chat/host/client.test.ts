//! The chat's client over the window's pipe: the frames of a link become the core's events in the
//! order the window sent them, the core speaks to localixd through the pipe, a link that ended
//! reaches the core after what came before it, an older link's late frames are dropped, and the
//! core's restart asks the window for a new link only once the one it had is gone.
import { describe, expect, test } from 'bun:test'
import { createClient } from './client'
import { agent, hello } from '../test-acp'

const quiet = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} }
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

interface Sent { readonly id?: number; readonly method?: string; readonly params?: Record<string, unknown> }

function tab() {
  const sent: Sent[] = []
  const asks: Record<string, unknown>[] = []
  const relinks: number[] = []
  const client = createClient({
    wire: (text) => sent.push(JSON.parse(text) as Sent),
    send: (ask) => asks.push(ask),
    relink: () => relinks.push(relinks.length),
    version: '0.5.0',
    log: quiet,
  })
  const answer = (method: string, result: unknown, link = 1) => {
    const asked = sent.findLast((message) => message.method === method)
    client.frame('batch', [{ jsonrpc: '2.0', id: asked?.id, result }], link)
  }
  return { client, sent, asks, relinks, answer }
}

describe('the client over the window’s pipe', () => {
  test('a link that began connects as Localix Code and the chat is ready', async () => {
    const { client, sent, answer } = tab()
    client.frame('begun', { folder: '/w/shop' }, 1)
    expect(sent[0]?.method).toBe('initialize')
    expect(sent[0]?.params?.['info']).toEqual({ name: 'llxcode', title: 'Localix Code', version: '0.5.0' })
    expect(sent[0]?.params?.['capabilities']).toEqual({ _meta: { 'ai.localix/protocol': 4 } })
    answer('initialize', hello([agent('claude-acp')]))
    await settle()
    const { view, route } = client.store.snapshot()
    expect(view.connection.phase).toBe('ready')
    expect(view.connection.harnesses.map((harness) => String(harness.id))).toEqual(['claude-acp'])
    expect(route).toEqual({ kind: 'home' })
    expect(sent.map((message) => message.method)).toContain('session/list')
  })

  test('the chat the tab kept is opened again', async () => {
    const { client, sent, answer } = tab()
    client.frame('begun', { folder: '/w/shop', kept: 's-kept' }, 1)
    answer('initialize', hello([agent('claude-acp')]))
    await settle()
    expect(client.store.snapshot().view.open['s-kept' as never]).toBeDefined()
    expect(sent.some((message) => message.method === 'session/resume' && message.params?.['sessionId'] === 's-kept')).toBe(true)
  })

  test('a link that closed reaches the core, and its restart asks the window for a new one', async () => {
    const { client, answer, relinks } = tab()
    client.frame('begun', { folder: '/w/shop' }, 1)
    answer('initialize', hello([agent('claude-acp')]))
    await settle()
    client.frame('closed', { crashed: true }, 1)
    await settle()
    expect(client.store.snapshot().view.connection.phase).not.toBe('ready')
    // The core waits a second before it starts localixd again.
    await new Promise((resolve) => setTimeout(resolve, 1100))
    expect(relinks.length).toBe(1)
  })

  test('an older link’s late frames are dropped', async () => {
    const { client, sent } = tab()
    client.frame('begun', { folder: '/w/shop' }, 2)
    const before = sent.length
    client.frame('begun', { folder: '/w/old' }, 1)
    expect(sent.length).toBe(before)
  })

  test('localixd that could not be installed is the core’s missing daemon', async () => {
    const { client } = tab()
    client.frame('installing', { version: '0.2.1' }, 1)
    expect(client.store.snapshot().setup).toBe('Installing localixd 0.2.1…')
    client.frame('failed', { missing: true, why: 'no network' }, 1)
    await settle()
    expect(client.store.snapshot().setup).toBeNull()
    expect(client.store.snapshot().view.connection.phase).toBe('missing')
  })

  test('a frame that is not the link’s is left to the page', () => {
    const { client } = tab()
    expect(client.frame('editor', { name: 'cart.ts' })).toBe(false)
  })
})
