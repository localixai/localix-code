/**
 * The machine's browser: the worker's own connection to localixd serves the window tool to the
 * person's other clients on this computer (`_ai.localix/browser/serve`), when the daemon offers
 * it, and answers their calls with the same tools the panel serves.
 */
import { describe, expect, test } from 'bun:test'

import type { ConnectOptions, Connection } from '@localix-ai/localixd-sdk'
import type { Toolbox } from '@localix-code/runtime'

import { serveMachine } from '../src/machine/serve.ts'

const tools: Toolbox = {
  instructions: 'The browser.',
  list: () => [{ name: 'window', description: 'w', inputSchema: { type: 'object' } }],
  call: async () => ({ text: 'Opened.', isError: false }),
}

/** A daemon that says it has the machine's browser or not, and what it was asked. */
function daemon(browser: boolean) {
  const asked: { method: string; params: unknown }[] = []
  let options: ConnectOptions | null = null
  const connect = async (given: ConnectOptions): Promise<Connection> => {
    options = given
    return {
      daemon: browser ? { browser: true } : {},
      ended: new Promise(() => undefined),
      close: () => asked.push({ method: 'close', params: null }),
      localix: {
        request: async (method: string, params: unknown) => {
          asked.push({ method, params })
          return {}
        },
      },
    } as unknown as Connection
  }
  return { asked, connect, options: () => options }
}

const transport = { send: () => undefined, start: () => undefined, close: () => undefined }

describe('the machine’s browser', () => {
  test('serves under its id when the daemon offers it', async () => {
    const lxd = daemon(true)
    const said: string[] = []
    const served = await serveMachine({
      transport,
      connect: lxd.connect,
      tools,
      serverId: 'chrome-machine-1',
      version: '0.1.0',
      log: (text) => said.push(text),
    })
    expect(served.served).toBe(true)
    expect(lxd.asked).toEqual([
      { method: '_ai.localix/browser/serve', params: { serverId: 'chrome-machine-1' } },
    ])
    expect(said).toEqual([])
  })

  test('an older daemon is told nothing, and the reason is logged once', async () => {
    const lxd = daemon(false)
    const said: string[] = []
    const served = await serveMachine({
      transport,
      connect: lxd.connect,
      tools,
      serverId: 'chrome-machine-1',
      version: '0.1.0',
      log: (text) => said.push(text),
    })
    expect(served.served).toBe(false)
    expect(lxd.asked).toEqual([{ method: 'close', params: null }])
    expect(said).toEqual(['localixd offers no machine browser: update it for the app’s agents'])
  })

  test('answers an agent’s MCP call with the tools, and declines any permission asked', async () => {
    const lxd = daemon(true)
    await serveMachine({
      transport,
      connect: lxd.connect,
      tools,
      serverId: 'chrome-machine-1',
      version: '0.1.0',
      log: () => undefined,
    })
    const handlers = lxd.options()?.handlers
    const relayed = handlers?.['mcp/message']
    expect(relayed).toBeDefined()
    const reply = await relayed?.(
      {
        serverId: 'chrome-machine-1',
        requestId: 'localixd-browser-1',
        method: 'tools/call',
        params: { name: 'window', arguments: { action: 'open', url: 'https://example.com' } },
      },
      {} as never,
    )

    expect(reply).toMatchObject({ result: { content: [{ text: 'Opened.' }], isError: false } })
    const asked = await handlers?.['session/request_permission']({} as never, {} as never)
    expect(asked).toEqual({ outcome: { outcome: 'cancelled' } })
    expect(lxd.options()?.client).toEqual({
      name: 'localix-code-chrome-browser',
      title: 'Localix Code for Chrome',
      version: '0.1.0',
    })
  })
})
