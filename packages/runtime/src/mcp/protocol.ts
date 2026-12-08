/**
 * The MCP protocol a host's tools are served by, pure: `initialize`, `ping`, `tools/list` and
 * `tools/call`, everything else refused as an unknown method. Two doors use it: a JSON-RPC message
 * in and its answer out (`answer`, an editor's HTTP server), and a method with its params in and
 * a result or an error out (`respond`, a message the daemon relays to this client, ACP's
 * `mcp/message`). The tools are a port (`Toolbox`), so the protocol is tested with no host, and a
 * tool that throws is a tool error the agent reads, not a protocol error that ends its turn.
 */
import type { WindowTool } from '../window/tool.ts'

/** A tool as `tools/list` names it. */
export interface ToolInfo {
  readonly name: string
  readonly description: string
  readonly inputSchema: object
}

/** A picture a tool gives back: base64 with no `data:` prefix, and its type. */
export interface ToolImage {
  readonly data: string
  readonly mimeType: string
}

/** What a tool call gives back: its text, whether the call failed, and any pictures. */
export interface ToolOutput {
  readonly text: string
  readonly isError: boolean
  readonly images?: readonly ToolImage[]
}

export interface Toolbox {
  /** What these tools are for, as `initialize` tells the agent. */
  readonly instructions: string
  readonly list: () => readonly ToolInfo[]
  readonly call: (name: string, input: Readonly<Record<string, unknown>>) => Promise<ToolOutput>
}

/** A method's answer with no envelope: its result, or its error. */
export type McpReply =
  | { readonly result: object }
  | { readonly error: { readonly code: number; readonly message: string } }

/** The versions this server speaks, newest first: an `initialize` asking for another gets the first. */
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const

const SERVER = { name: 'Localix Code', version: '1' }

type Id = string | number | null

type Fields = Readonly<Record<string, unknown>>

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const idOf = (value: unknown): Id =>
  typeof value === 'string' || typeof value === 'number' ? value : null

const fail = (code: number, message: string): McpReply => ({ error: { code, message } })

function initialize(box: Toolbox, params: Fields): McpReply {
  const asked = params['protocolVersion']
  const known = VERSIONS.find((v) => v === asked)
  return {
    result: {
      protocolVersion: known ?? VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: SERVER,
      instructions: box.instructions,
    },
  }
}

/** A tool's output as MCP content: its text first, then its pictures. */
const contentOf = (out: ToolOutput): object[] => [
  { type: 'text', text: out.text },
  ...(out.images ?? []).map((image) => ({ type: 'image', ...image })),
]

async function call(box: Toolbox, params: Fields): Promise<McpReply> {
  const name = params['name']
  const input = params['arguments'] ?? {}
  if (typeof name !== 'string' || !isFields(input)) {
    return fail(-32602, 'tools/call takes a tool name and an object of arguments')
  }
  try {
    const out = await box.call(name, input)
    return { result: { content: contentOf(out), isError: out.isError } }
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error)
    return { result: { content: [{ type: 'text', text }], isError: true } }
  }
}

type Method = (box: Toolbox, params: Fields) => McpReply | Promise<McpReply>

/** What each method offered answers. */
const METHODS: Readonly<Record<string, Method>> = {
  initialize,
  ping: () => ({ result: {} }),
  'tools/list': (box) => ({ result: { tools: box.list() } }),
  'tools/call': call,
}

/** The answer to `method` with `params`, as a result or an error. */
export async function respond(box: Toolbox, method: string, params: unknown): Promise<McpReply> {
  const answers = Object.hasOwn(METHODS, method) ? METHODS[method] : undefined
  if (answers === undefined) return fail(-32601, `${method} is not offered`)
  return answers(box, isFields(params) ? params : {})
}

/** The answer to one message, or `null` when it is a notification (no id, nothing to answer). */
export async function answer(box: Toolbox, message: unknown): Promise<object | null> {
  if (!isFields(message) || message['jsonrpc'] !== '2.0' || typeof message['method'] !== 'string') {
    const id = isFields(message) ? idOf(message['id']) : null
    return { jsonrpc: '2.0', id, ...fail(-32600, 'not a JSON-RPC request') }
  }
  if (!('id' in message)) return null
  const reply = await respond(box, message['method'], message['params'])
  return { jsonrpc: '2.0', id: idOf(message['id']), ...reply }
}

/** `others` with the window's tool first: a call of the window's goes to it. */
export const withWindow = (window: WindowTool, others: Toolbox): Toolbox => ({
  instructions: others.instructions,
  list: () => [window.info, ...others.list()],
  call: (name, input) =>
    name === window.info.name ? window.call(input) : others.call(name, input),
})
