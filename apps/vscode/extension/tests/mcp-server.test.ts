/**
 * The editor's MCP server's HTTP door: only this machine, only with the token, only POST, no page
 * of another site. The protocol behind it is the runtime's (`packages/runtime/tests/mcp-protocol`).
 */
import { afterEach, describe, expect, test } from 'bun:test'

import type { Toolbox } from '@localix-code/runtime'
import { serveMcp } from '../src/mcp/mcp-http.ts'
import type { McpHttp } from '../src/mcp/mcp-http.ts'

const box: Toolbox = {
  instructions: 'Tools of the editor.',
  list: () => [{ name: 'diagnostics', description: 'Problems', inputSchema: { type: 'object' } }],
  call: async (name, input) => ({ text: `${name} ${JSON.stringify(input)}`, isError: false }),
}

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
