/**
 * The MCP protocol every host's tools are served by: initialize, tools listed and called (text and
 * pictures), notifications unanswered, anything else refused; the same answers with no JSON-RPC
 * envelope for a message the daemon relays (`mcp/message`); and the window tool put first.
 */
import { describe, expect, test } from 'bun:test'

import type { Toolbox, WindowHost } from '../src/index.ts'
import { answer, respond, windowTool, withWindow } from '../src/index.ts'

const box: Toolbox = {
  instructions: 'Tools of the editor.',
  list: () => [
    {
      name: 'diagnostics',
      description: 'The problems VS Code knows of',
      inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
    },
  ],
  call: async (name, input) => {
    if (name === 'boom') throw new Error('it broke')
    if (name === 'shot') {
      return {
        text: '1280x800',
        isError: false,
        images: [{ data: 'AAAA', mimeType: 'image/jpeg' }],
      }
    }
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
    expect(reply).toMatchObject({ result: { instructions: 'Tools of the editor.' } })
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

describe('pictures, a relayed message, and the window first', () => {
  test('the pictures of a tool follow its text as image content', async () => {
    const shot = await answer(box, {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'shot', arguments: {} },
    })
    expect(shot).toMatchObject({
      result: {
        content: [
          { type: 'text', text: '1280x800' },
          { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' },
        ],
        isError: false,
      },
    })
  })

  test('a message the daemon relays is answered as a result or an error, with no envelope', async () => {
    expect(await respond(box, 'tools/list', null)).toMatchObject({
      result: { tools: [{ name: 'diagnostics' }] },
    })
    expect(await respond(box, 'resources/list', {})).toMatchObject({ error: { code: -32601 } })
    expect(await respond(box, 'tools/call', { name: 'boom' })).toMatchObject({
      result: { isError: true },
    })
  })

  test('the window tool is listed first and answers its own calls, pictures too', async () => {
    const host: WindowHost = {
      kinds: ['browser'],
      description: 'The browser.',
      state: () => [],
      tabs: () => [],
      acts: {
        screenshot: async () => ({ text: 'w1', images: [{ data: 'BBBB', mimeType: 'image/png' }] }),
      },
    }
    const both = withWindow(windowTool(host), box)
    expect(both.list().map((tool) => tool.name)).toEqual(['window', 'diagnostics'])
    // Here from the first turn, and never called beside others as one that only reads.
    expect(both.list()[0]).toMatchObject({ _meta: { 'anthropic/alwaysLoad': true } })
    expect(both.list()[0]?.annotations).toBeUndefined()
    expect(both.instructions).toBe('Tools of the editor.')
    const shot = await both.call('window', { action: 'screenshot' })
    expect(shot).toEqual({
      text: 'w1',
      isError: false,
      images: [{ data: 'BBBB', mimeType: 'image/png' }],
    })
    expect(await both.call('diagnostics', {})).toMatchObject({ text: 'diagnostics {}' })
  })
})
