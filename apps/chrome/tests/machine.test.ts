/**
 * The machine's browser: the worker's own connection to localixd serves the window tool to the
 * person's other clients on this computer (`_ai.localix/browser/serve`), when the daemon offers
 * it, and answers their calls with the same tools the panel serves.
 */
import { describe, expect, test } from 'bun:test'

import type { ConnectOptions, Connection } from '@localix-ai/localixd-sdk'
import type { Toolbox } from '@localix-code/runtime'

import { serveMachine } from '../src/machine/serve.ts'

/** A caller's toolbox, saying whose it is in each answer. */
const toolbox = (caller: number | null, scope: string | null = null): Toolbox => ({
  instructions: 'The browser.',
  list: () => [{ name: 'window', description: 'w', inputSchema: { type: 'object' } }],
  call: async () => ({
    text: `Opened for ${String(caller)}${scope === null ? '' : ` in ${scope}`}.`,
    isError: false,
  }),
})
const tools = (caller: number | null, scope: string | null = null): Toolbox =>
  toolbox(caller, scope)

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

    expect(reply).toMatchObject({
      result: { content: [{ text: 'Opened for null.' }], isError: false },
    })
    const asked = await handlers?.['session/request_permission']({} as never, {} as never)
    expect(asked).toEqual({ outcome: { outcome: 'cancelled' } })
    expect(lxd.options()?.client).toEqual({
      name: 'localix-code-chrome-browser',
      title: 'Localix Code for Chrome',
      version: '0.1.0',
    })
  })
})

/** What a try came to over a transport of its own, and how often that was closed. */
const tried = async (connect: () => Promise<Connection>) => {
  let closed = 0
  const outcome = await serveMachine({
    transport: { ...transport, close: () => (closed += 1) },
    connect,
    tools,
    serverId: 'chrome-machine-1',
    version: '0.1.0',
    log: () => undefined,
  }).catch((error: unknown) => error)
  return { outcome, closed }
}

describe('a localixd that refuses', () => {
  test('the connection is ended with it: its port closed, the reason told on', async () => {
    const why = new Error('initialize was refused')
    expect(await tried(() => Promise.reject(why))).toEqual({ outcome: why, closed: 1 })
  })

  test('the browser is ended with it, though it took the connection', async () => {
    const why = new Error('browser/serve was refused')
    const connect = async () =>
      ({
        ...(await daemon(true).connect({} as ConnectOptions)),
        localix: { request: () => Promise.reject(why) },
      }) as unknown as Connection
    expect(await tried(connect)).toEqual({ outcome: why, closed: 1 })
  })
})

describe('the machine’s browser’s callers', () => {
  test('each caller the daemon names is answered by its own tools', async () => {
    const lxd = daemon(true)
    await serveMachine({
      transport,
      connect: lxd.connect,
      tools,
      serverId: 'chrome-machine-1',
      version: '0.1.0',
      log: () => undefined,
    })
    const relayed = lxd.options()?.handlers?.['mcp/message']
    const call = (caller: number) =>
      relayed?.(
        {
          serverId: 'chrome-machine-1',
          requestId: `localixd-browser-${caller}`,
          method: 'tools/call',
          params: { name: 'window', arguments: { action: 'tabs' } },
          _meta: { 'ai.localix/caller': caller },
        },
        {} as never,
      )
    expect(await call(7)).toMatchObject({ result: { content: [{ text: 'Opened for 7.' }] } })
    expect(await call(9)).toMatchObject({ result: { content: [{ text: 'Opened for 9.' }] } })
  })
})

async function relayedTo() {
  const lxd = daemon(true)
  await serveMachine({
    transport,
    connect: lxd.connect,
    tools,
    serverId: 'chrome-machine-1',
    version: '0.1.0',
    log: () => undefined,
  })
  const handler = lxd.options()?.handlers?.['mcp/message']
  return (params: unknown) =>
    handler?.(
      {
        serverId: 'chrome-machine-1',
        requestId: 'r',
        method: 'tools/call',
        params,
        _meta: { 'ai.localix/caller': 7 },
      } as never,
      {} as never,
    )
}

const call = (scope?: unknown) => ({
  name: 'window',
  arguments: {},
  ...(scope === undefined ? {} : { _meta: { 'ai.localix.code/scope': scope } }),
})

describe('the machine’s browser’s chats', () => {
  test('two chats on one connection are answered by tools of their own', async () => {
    const send = await relayedTo()
    expect(await send(call('chat-a'))).toMatchObject({
      result: { content: [{ text: 'Opened for 7 in chat-a.' }] },
    })
    expect(await send(call('chat-b'))).toMatchObject({
      result: { content: [{ text: 'Opened for 7 in chat-b.' }] },
    })
    expect(await send(call())).toMatchObject({ result: { content: [{ text: 'Opened for 7.' }] } })
  })

  test('a scope that is no scope is refused before any tool is reached', async () => {
    const send = await relayedTo()
    for (const scope of ['', 5, null]) {
      expect(await send(call(scope))).toMatchObject({ error: { code: -32602 } })
    }
  })
})
