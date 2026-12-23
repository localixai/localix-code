/**
 * The connection over a process's stdio, against a daemon in memory that reads what the extension
 * writes and writes lines back: `initialize` with this client's capabilities, the answer fed as
 * `connected`; an answer and the notification written right after it fed in that order; the
 * daemon's question fed as `asked` and answered from the core's `reply`, also once withdrawn;
 * the process's end heard by the host after the connection, and a refusal leaving the process
 * open to the host.
 */
import { describe, expect, test } from 'bun:test'

import type { HostEvent } from '@localix-code/core'
import type { ClientCapabilities, TransportListener } from '@localix-ai/localixd-sdk'
import { LOCALIX_PROTOCOL } from '@localix-ai/localixd-sdk'

import type { Toolbox } from '../src/index.ts'
import { DaemonLink, watched } from '../src/link.ts'

const S = '6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03'

const GREETING = {
  protocolVersion: 2,
  info: { name: 'localixd', version: '0.1.2' },
  capabilities: { _meta: { 'ai.localix/protocol': LOCALIX_PROTOCOL } },
  _meta: { 'ai.localix/daemon': { version: '0.1.2', protocol: LOCALIX_PROTOCOL, harnesses: [] } },
}

const quiet = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} }
const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5))

interface Message {
  readonly jsonrpc?: string
  readonly id?: number | string
  readonly method?: string
  readonly params?: Record<string, unknown>
  readonly result?: unknown
  readonly error?: { readonly code: number }
}

/** A process's stdio in memory: what the extension writes, and the listener it hands over to. */
function memory() {
  const written: Message[] = []
  const at: { listener: TransportListener | null } = { listener: null }
  const closed: number[] = []
  const stdio = {
    send: (text: string) => {
      written.push(JSON.parse(text) as Message)
    },
    start: (listener: TransportListener) => {
      at.listener = listener
    },
    close: () => {
      closed.push(closed.length)
    },
  }
  return { written, stdio, at, closed }
}

/** The extension's link over a transport whose other end is this test; `core` answers events. */
async function connected(
  core: (event: HostEvent, link: DaemonLink) => void = () => {},
  capabilities?: ClientCapabilities,
  mcp?: Toolbox,
) {
  const events: HostEvent[] = []
  const ended: unknown[] = []
  const served: string[] = []
  const { written, stdio, at, closed } = memory()
  const wire = watched(stdio, (reason) => ended.push(reason))
  const link: DaemonLink = new DaemonLink({
    feed: (event) => {
      events.push(event)
      core(event, link)
    },
    log: quiet,
    client: { name: 'test', version: '0.0.0' },
    ...(capabilities === undefined ? {} : { capabilities }),
    ...(mcp === undefined ? {} : { mcp: (serverId: string) => (served.push(serverId), mcp) }),
  })
  const drained = link.open(wire)
  const say = (...messages: object[]) => {
    for (const each of messages) at.listener?.message(JSON.stringify({ jsonrpc: '2.0', ...each }))
  }
  const hello = written[0]
  say({ id: hello?.id, result: GREETING })
  await turn()
  return { events, written, wire, link, say, hello, ended, at, closed, drained, served }
}

describe('the connection', () => {
  test('initialize names the client and its capabilities; the answer is `connected`', async () => {
    const { events, hello } = await connected()
    expect(hello?.method).toBe('initialize')
    expect(hello?.params).toEqual({
      protocolVersion: 2,
      info: { name: 'test', version: '0.0.0' },
      capabilities: {
        elicitation: { form: {}, url: {} },
        _meta: { 'ai.localix/protocol': LOCALIX_PROTOCOL },
      },
    })
    expect(events).toEqual([{ kind: 'connected', answer: GREETING }])
  })

  test('a host that shows no forms says so: its own capabilities go to initialize', async () => {
    const { hello } = await connected(() => {}, {})
    expect(hello?.params?.['capabilities']).toEqual({
      _meta: { 'ai.localix/protocol': LOCALIX_PROTOCOL },
    })
  })

  test('a request of the host’s own goes out apart from the core and comes back to it', async () => {
    const { events, written, link, say } = await connected()
    const answered = link.request('_ai.localix/files/search', { root: '/w', query: 'cart' })
    const asked = written.at(-1)
    expect(asked?.method).toBe('_ai.localix/files/search')
    say({ id: asked?.id, result: { matches: [], truncated: false } })
    expect(await answered).toEqual({ matches: [], truncated: false })
    expect(events.map((event) => event.kind)).toEqual(['connected'])
  })

  test('a request the core gives up is cancelled on the wire and its answer is not fed', async () => {
    const { events, written, link, say } = await connected()
    link.call({
      kind: 'call',
      call: 7,
      method: 'auth/login',
      params: { methodId: 'openrouter', _meta: { 'ai.localix/harness': { id: 'localix-cli' } } },
    })
    const asked = written.at(-1)
    link.abandon({ kind: 'abandon', call: 7 })
    expect(written.at(-1)).toEqual({
      jsonrpc: '2.0',
      method: '$/cancel_request',
      params: { requestId: asked?.id },
    })
    say({ id: asked?.id, error: { code: -32800, message: 'the request was cancelled' } })
    await turn()
    expect(events.map((event) => event.kind)).toEqual(['connected'])
  })

  test('an answer and the notification right after it are fed in the order they came', async () => {
    const { events, written, link, say } = await connected()
    link.call({ kind: 'call', call: 0, method: 'session/list', params: {} })
    const asked = written.at(-1)
    say(
      { id: asked?.id, result: { sessions: [] } },
      { method: '_ai.localix/projects/changed', params: { projects: [] } },
    )
    await turn()
    expect(events.slice(1).map((event) => event.kind)).toEqual(['result', 'notified'])
  })
})

describe('a host’s request with no connection', () => {
  test('a request made with no connection waits for the next one and goes out on it', async () => {
    const link = new DaemonLink({ feed: () => {}, log: quiet, client: { name: 't', version: '0' } })
    const answered = link.request('_ai.localix/files/search', { root: '/w', query: 'cart' })
    const { written, stdio, at } = memory()
    void link.open(stdio)
    const say = (each: object) => at.listener?.message(JSON.stringify({ jsonrpc: '2.0', ...each }))
    say({ id: written[0]?.id, result: GREETING })
    await turn()
    const asked = written.at(-1)
    expect(asked?.method).toBe('_ai.localix/files/search')
    say({ id: asked?.id, result: { matches: [], truncated: false } })
    expect(await answered).toEqual({ matches: [], truncated: false })
  })

  test('a request waiting for a connection fails when the daemon refuses it', async () => {
    const link = new DaemonLink({ feed: () => {}, log: quiet, client: { name: 't', version: '0' } })
    const answered = link.request('_ai.localix/daemon/info', {})
    const { written, stdio, at } = memory()
    void link.open(stdio)
    const hello = written[0]
    at.listener?.message(
      JSON.stringify({ jsonrpc: '2.0', id: hello?.id, error: { code: -32603, message: 'no' } }),
    )
    expect(answered).rejects.toThrow()
  })
})

describe('the daemon’s questions, and the end', () => {
  test('a question is fed as asked and answered from the core, a withdrawn one too', async () => {
    // As the core does: a withdrawn question is answered cancelled in the same step.
    const cancelled = { outcome: { outcome: 'cancelled' } }
    const { events, written, link, say } = await connected((event, at) => {
      if ('ask' in event && !('request' in event))
        at.reply({ kind: 'reply', ask: event.ask, result: cancelled })
    })
    const permission = {
      sessionId: S,
      title: 'Run ls',
      subject: { type: 'tool_call', toolCall: { toolCallId: 'c1', title: 'Run ls' } },
      options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
    }
    say({ id: 41, method: 'session/request_permission', params: permission })
    await turn()
    expect(events.at(-1)).toMatchObject({ kind: 'asked', ask: 41 })
    const chosen = { outcome: { outcome: 'selected', optionId: 'allow' } }
    link.reply({ kind: 'reply', ask: 41, result: chosen })
    await turn()
    expect(written.at(-1)).toEqual({ jsonrpc: '2.0', id: 41, result: chosen })

    say({ id: 42, method: 'session/request_permission', params: permission })
    say({ method: '$/cancel_request', params: { requestId: 42 } })
    await turn()
    expect(events.at(-1)).toEqual({ kind: 'withdrawn', ask: 42 })
    expect(written.at(-1)).toEqual({ jsonrpc: '2.0', id: 42, result: cancelled })
  })

  test('a withdrawn question the core does not answer is answered cancelled by the SDK', async () => {
    const { written, say } = await connected()
    const params = {
      device: { id: 'phone', name: 'Phone' },
      capability: 'sessions.read',
      target: {},
      method: 'session/list',
    }
    say({ id: 7, method: '_ai.localix/access/ask', params })
    say({ method: '$/cancel_request', params: { requestId: 7 } })
    await turn()
    expect(written.at(-1)).toMatchObject({ id: 7, error: { code: -32800 } })
  })

  test('a question with no id is refused and never shown: it could not be told from another', async () => {
    const { events, written, say } = await connected()
    const before = events.length
    const options = [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }]
    const params = { sessionId: S, title: 'Run ls', options }
    say({ id: null, method: 'session/request_permission', params })
    await turn()
    expect(events.length).toBe(before)
    expect(written.at(-1)).toMatchObject({ id: null, error: { code: -32600 } })
  })

  test('messages handed over already parsed are read as text is, in order', async () => {
    const { events, written, link, at } = await connected()
    link.call({ kind: 'call', call: 0, method: 'session/list', params: {} })
    const asked = written.at(-1)
    at.listener?.value({ jsonrpc: '2.0', id: asked?.id, result: { sessions: [] } })
    at.listener?.value({
      jsonrpc: '2.0',
      method: '_ai.localix/projects/changed',
      params: { projects: [] },
    })
    await turn()
    expect(events.slice(1).map((event) => event.kind)).toEqual(['result', 'notified'])
  })
})

/** The agent's MCP message `method`, relayed by the daemon to this client's server. */
const relayed = (id: number, method: string, params: object = {}) => ({
  id,
  method: 'mcp/message',
  params: { serverId: 'browser-1', requestId: `r${id}`, method, params },
})

describe('the tools this client serves the agent (`mcp/message`)', () => {
  const tools: Toolbox = {
    instructions: 'The browser.',
    list: () => [{ name: 'window', description: 'Tabs.', inputSchema: {} }],
    call: async (name, input) => ({ text: `${name} ${String(input['action'])}`, isError: false }),
  }

  test('a relayed message is answered by the host’s tools, apart from the core', async () => {
    const { events, written, say, served } = await connected(undefined, undefined, tools)
    const before = events.length
    say(relayed(51, 'tools/list'))
    say(relayed(52, 'tools/call', { name: 'window', arguments: { action: 'list' } }))
    await turn()
    expect(written.find((m) => m.id === 51)).toMatchObject({
      result: { result: { tools: [{ name: 'window' }] } },
    })
    expect(written.find((m) => m.id === 52)).toMatchObject({
      result: { result: { content: [{ type: 'text', text: 'window list' }], isError: false } },
    })
    expect(events.length).toBe(before)
    // The tools are asked for by the server id the call came under: a chat's own.
    expect(served).toEqual(['browser-1', 'browser-1'])
  })

  test('a method the tools do not offer is their error, inside the answer', async () => {
    const { written, say } = await connected(undefined, undefined, tools)
    say(relayed(53, 'resources/list'))
    await turn()
    expect(written.at(-1)).toMatchObject({ id: 53, result: { error: { code: -32601 } } })
  })

  test('a client that serves no tools refuses the message', async () => {
    const { written, say } = await connected()
    say(relayed(54, 'tools/list'))
    await turn()
    expect(written.at(-1)).toMatchObject({ id: 54, error: { code: -32601 } })
  })
})

describe('the process’s end and the transport', () => {
  test('its end reaches the host once, and the connection settles after what came before it', async () => {
    const { events, written, link, wire, ended, at, closed, drained } = await connected()
    link.call({ kind: 'call', call: 0, method: 'session/list', params: {} })
    const asked = written.at(-1)
    at.listener?.message(
      JSON.stringify({ jsonrpc: '2.0', id: asked?.id, result: { sessions: [] } }),
    )
    const exit = { kind: 'exit', code: 0, signal: null }
    at.listener?.end(exit)
    expect(ended).toEqual([exit])
    await drained
    expect(events.slice(1).map((event) => event.kind)).toEqual(['result'])
    expect(closed).toEqual([])
    wire.close()
    expect(closed).toEqual([0])
  })

  test('a refusal leaves the transport open; closing it is the host’s, its end still heard', async () => {
    const events: HostEvent[] = []
    const ended: unknown[] = []
    const { written, stdio, at, closed } = memory()
    const wire = watched(stdio, (reason) => ended.push(reason))
    const link = new DaemonLink({
      feed: (event) => events.push(event),
      log: quiet,
      client: { name: 'test', version: '0.0.0' },
    })
    const drained = link.open(wire)
    const other = { ...GREETING, capabilities: { _meta: { 'ai.localix/protocol': 99 } } }
    at.listener?.message(JSON.stringify({ jsonrpc: '2.0', id: written[0]?.id, result: other }))
    await drained
    expect(events.map((event) => event.kind)).toEqual(['refused'])
    expect(closed).toEqual([])
    wire.close()
    expect(closed).toEqual([0])
    const exit = { kind: 'exit', code: 0, signal: null }
    at.listener?.end(exit)
    expect(ended).toEqual([exit])
  })
})
