/**
 * The MCP protocol the editor's server speaks, pure: one JSON-RPC message in, its answer out
 * (`null` for a notification). It knows `initialize`, `ping`, `tools/list` and `tools/call`;
 * everything else is refused as an unknown method. The tools themselves are a port (`Toolbox`),
 * so the protocol is tested without VS Code, and a tool that throws is a tool error the agent
 * reads, not a protocol error that ends its turn.
 */

/** A tool as `tools/list` names it. */
export interface ToolInfo {
  readonly name: string
  readonly description: string
  readonly inputSchema: object
}

/** What a tool call gives back: its text, and whether the call failed. */
export interface ToolOutput {
  readonly text: string
  readonly isError: boolean
}

export interface Toolbox {
  readonly list: () => readonly ToolInfo[]
  readonly call: (name: string, input: Readonly<Record<string, unknown>>) => Promise<ToolOutput>
}

/** The versions this server speaks, newest first: an `initialize` asking for another gets the first. */
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const

const SERVER = { name: 'Localix Code', version: '1' }

type Id = string | number | null

type Fields = Readonly<Record<string, unknown>>

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const idOf = (value: unknown): Id =>
  typeof value === 'string' || typeof value === 'number' ? value : null

const ok = (id: Id, result: object): object => ({ jsonrpc: '2.0', id, result })

const fail = (id: Id, code: number, message: string): object => ({
  jsonrpc: '2.0',
  id,
  error: { code, message },
})

function initialize(params: Fields): object {
  const asked = params['protocolVersion']
  const known = VERSIONS.find((v) => v === asked)
  return {
    protocolVersion: known ?? VERSIONS[0],
    capabilities: { tools: {} },
    serverInfo: SERVER,
    instructions:
      'Tools of the VS Code window the person works in: what its language servers know ' +
      '(problems, definitions, references, symbols) and the tools other extensions offer.',
  }
}

async function call(box: Toolbox, id: Id, params: Fields): Promise<object> {
  const name = params['name']
  const input = params['arguments'] ?? {}
  if (typeof name !== 'string' || !isFields(input)) {
    return fail(id, -32602, 'tools/call takes a tool name and an object of arguments')
  }
  try {
    const out = await box.call(name, input)
    return ok(id, { content: [{ type: 'text', text: out.text }], isError: out.isError })
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error)
    return ok(id, { content: [{ type: 'text', text }], isError: true })
  }
}

type Method = (box: Toolbox, id: Id, params: Fields) => object | Promise<object>

/** What each method offered answers. */
const METHODS: Readonly<Record<string, Method>> = {
  initialize: (_box, id, params) => ok(id, initialize(params)),
  ping: (_box, id) => ok(id, {}),
  'tools/list': (box, id) => ok(id, { tools: box.list() }),
  'tools/call': call,
}

/** The answer to one message, or `null` when it is a notification (no id, nothing to answer). */
export async function answer(box: Toolbox, message: unknown): Promise<object | null> {
  if (!isFields(message) || message['jsonrpc'] !== '2.0' || typeof message['method'] !== 'string') {
    return fail(isFields(message) ? idOf(message['id']) : null, -32600, 'not a JSON-RPC request')
  }
  if (!('id' in message)) return null
  const id = idOf(message['id'])
  const params = isFields(message['params']) ? message['params'] : {}
  const method = METHODS[message['method']]
  return method === undefined
    ? fail(id, -32601, `${message['method']} is not offered`)
    : method(box, id, params)
}
