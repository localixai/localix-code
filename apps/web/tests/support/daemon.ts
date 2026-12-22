/**
 * A localixd in memory for a window's tests: it takes the `initialize` as a daemon of the
 * client's own protocol, answers each other request by a function of the test's (undefined: a
 * method it has not), records what it was sent, and asks the window in its turn.
 */
import type { Transport } from '../../src/host/platform/port.ts'

type Message = Readonly<Record<string, unknown>>

export interface FakeDaemon {
  readonly connect: () => Promise<Transport>
  /** The methods the window called, in order. */
  readonly called: readonly string[]
  /** Asks the window `method` as the daemon; what it answered. */
  readonly ask: (method: string, params: unknown) => Promise<Message>
}

const PROTOCOL = 'ai.localix/protocol'

function greeting(params: unknown): unknown {
  const sent = params as { capabilities: Record<'_meta', Record<string, number>> }
  const protocol = sent.capabilities['_meta'][PROTOCOL]
  return {
    protocolVersion: 2,
    info: { name: 'localixd', version: '0.1.2' },
    capabilities: { _meta: { [PROTOCOL]: protocol } },
    _meta: { 'ai.localix/daemon': { version: '0.1.2', protocol, harnesses: [] } },
  }
}

export function fakeDaemon(answer: (method: string) => unknown): FakeDaemon {
  const called: string[] = []
  const waiting = new Map<unknown, (message: Message) => void>()
  let heard: Parameters<Transport['start']>[0] | null = null
  let asked = 0
  const say = (message: Message) =>
    queueMicrotask(() => heard?.message(JSON.stringify({ jsonrpc: '2.0', ...message })))
  const answered = (method: string, params: unknown): Message => {
    const result = method === 'initialize' ? greeting(params) : answer(method)
    return result === undefined ? { error: { code: -32601, message: `no ${method}` } } : { result }
  }
  const transport = {
    start: (listener: Parameters<Transport['start']>[0]) => {
      heard = listener
    },
    send: (text: string) => {
      const { id, method, params, ...rest } = JSON.parse(text) as Message
      if (typeof method !== 'string') return waiting.get(id)?.(rest)
      called.push(method)
      if (id !== undefined) say({ id, ...answered(method, params) })
    },
    close: () => heard?.end({ clean: true, words: 'closed' }),
  } as unknown as Transport
  return {
    connect: () => Promise.resolve(transport),
    called,
    ask: (method, params) =>
      new Promise((done) => {
        const id = `ask-${(asked += 1)}`
        waiting.set(id, done)
        say({ id, method, params })
      }),
  }
}
