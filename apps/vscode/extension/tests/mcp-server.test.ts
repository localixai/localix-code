/**
 * The editor's MCP server the agent reaches: the protocol (initialize, tools listed and called,
 * notifications unanswered, anything else refused) over a fake toolbox, and the HTTP door (only
 * this machine, only with the token, only POST, no page of another site).
 */
import { afterEach, describe, expect, test } from 'bun:test'

import { answer } from '../src/mcp/mcp-protocol.ts'
import type { Toolbox } from '../src/mcp/mcp-protocol.ts'
import { serveMcp } from '../src/mcp/mcp-http.ts'
import type { McpHttp } from '../src/mcp/mcp-http.ts'

const box: Toolbox = {
  list: () => [
    {
      name: 'diagnostics',
      description: 'The problems VS Code knows of',
      inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
    },
  ],
  call: async (name, input) => {
    if (name === 'boom') throw new Error('it broke')
    return { text: `${name} ${JSON.stringify(input)}`, isError: false }
  },
}

describe('the protocol', () => {
  test('initialize says the version asked for, the tools, and who answers', async () => {
    const reply = await answer(box, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x' } },
    })
    expect(reply).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } },
    })
    expect(JSON.stringify(reply)).toContain('Localix Code')
  })

  test('a version it does not know is answered with its own', async () => {
    const reply = await answer(box, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '1999-01-01' },
    })
    expect(reply).toMatchObject({ result: { protocolVersion: '2025-06-18' } })
  })

  test('tools are listed and called; a failed call is a tool error, not a protocol one', async () => {
    expect(await answer(box, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).toMatchObject({
      result: { tools: [{ name: 'diagnostics' }] },
    })
    const called = await answer(box, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'diagnostics', arguments: { path: '/a.ts' } },
    })
    expect(called).toMatchObject({
      id: 3,
      result: { content: [{ type: 'text', text: 'diagnostics {"path":"/a.ts"}' }], isError: false },
    })
    const broken = await answer(box, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'boom', arguments: {} },
    })
    expect(broken).toMatchObject({ result: { content: [{ text: 'it broke' }], isError: true } })
  })

  test('a notification is not answered; an unknown method or a bad message is refused', async () => {
    expect(await answer(box, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
    expect(await answer(box, { jsonrpc: '2.0', id: 5, method: 'resources/list' })).toMatchObject({
      id: 5,
      error: { code: -32601 },
    })
    expect(await answer(box, [1, 2])).toMatchObject({ id: null, error: { code: -32600 } })
    expect(await answer(box, { jsonrpc: '2.0', id: 6, method: 'tools/call' })).toMatchObject({
      error: { code: -32602 },
    })
    expect(await answer(box, { jsonrpc: '2.0', id: 7, method: 'ping' })).toEqual({
      jsonrpc: '2.0',
      id: 7,
      result: {},
    })
  })
})

const post = (url: string, body: unknown, headers: Record<string, string>) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
    body: JSON.stringify(body),
  })

describe('the HTTP door', () => {
  let served: McpHttp | null = null
  afterEach(() => {
    served?.close()
    served = null
  })

  test('listens on this machine alone, with a token of its own', async () => {
    served = await serveMcp(box)
    expect(served.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
    expect(served.token.length).toBeGreaterThanOrEqual(32)
  })

  test('answers a request with the token, and a notification with 202 and no body', async () => {
    served = await serveMcp(box)
    const auth = { authorization: `Bearer ${served.token}` }
    const listed = await post(served.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, auth)
    expect(listed.status).toBe(200)
    expect(listed.headers.get('content-type')).toContain('application/json')
    expect(await listed.json()).toMatchObject({ result: { tools: [{ name: 'diagnostics' }] } })
    const told = await post(
      served.url,
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      auth,
    )
    expect(told.status).toBe(202)
    expect(await told.text()).toBe('')
  })

  test('refuses a request without the token, from a web page, or not a POST', async () => {
    served = await serveMcp(box)
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' }
    expect((await post(served.url, ping, {})).status).toBe(401)
    expect((await post(served.url, ping, { authorization: 'Bearer wrong' })).status).toBe(401)
    const fromPage = { authorization: `Bearer ${served.token}`, origin: 'https://evil.example' }
    expect((await post(served.url, ping, fromPage)).status).toBe(403)
    expect((await fetch(served.url, { method: 'GET' })).status).toBe(405)
    const elsewhere = served.url.replace('/mcp', '/other')
    expect((await post(elsewhere, ping, { authorization: `Bearer ${served.token}` })).status).toBe(
      404,
    )
  })
})
