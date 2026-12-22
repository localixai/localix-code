/**
 * The machine's browser, served by the extension's worker: its own connection to localixd
 * declares that it serves the window tool for the person's other clients on this computer
 * (`_ai.localix/browser/serve`, localixd's docs/protocol.md), and answers the calls the daemon
 * relays as `mcp/message`, with the same tools a panel serves its chat. An agent of the app opens
 * its pages here, in tabs of its own (`hands/tabs-chrome.ts`): each call is answered by the tools
 * of the caller the daemon names (`ai.localix/caller`), so one program never reaches the tabs
 * another opened, nor, on one connection, the tabs of another chat (the scope the app adds). The connection asks nothing of a person: a permission the daemon asks of it is
 * declined.
 */
import type {
  ClientHandlers,
  ConnectOptions,
  Connection,
  Transport,
} from '@localix-ai/localixd-sdk'
import { readMeta } from '@localix-ai/localixd-sdk'
import type { GivenFile } from '@localix-code/contracts'
import { readFiles, readScope } from '@localix-code/contracts'
import type { Toolbox } from '@localix-code/runtime'
import { respond } from '@localix-code/runtime'

export interface MachineDeps {
  readonly transport: Transport
  /** The SDK's `connect`. */
  readonly connect: (options: ConnectOptions) => Promise<Connection>
  /**
   * The tools of a caller the daemon names (`null` when it names none, an older daemon) in the
   * scope of the chat the app names (`null` for a call with none), for a call that carries `files`
   * for a page.
   */
  readonly tools: (
    caller: number | null,
    scope: string | null,
    files: readonly GivenFile[],
  ) => Toolbox
  /** The id the daemon relays the calls under: new for each worker. */
  readonly serverId: string
  readonly version: string
  readonly log: (text: string) => void
}

const CLIENT = { name: 'localix-code-chrome-browser', title: 'Localix Code for Chrome' }

/** What a try came to: served, and when the connection ends; or this daemon has none to serve. */
export type Served =
  | { readonly served: true; readonly ended: Promise<unknown> }
  | { readonly served: false }

/**
 * Connects and serves; not served when this daemon has no machine browser (then it is closed). A
 * daemon that refuses is closed too, before the reason is thrown on: the transport is this side's
 * to end (the SDK's `connect` leaves it open), and one left open keeps its localixd running.
 */
export async function serveMachine(deps: MachineDeps): Promise<Served> {
  try {
    return await served(deps)
  } catch (error) {
    deps.transport.close()
    throw error
  }
}

async function served(deps: MachineDeps): Promise<Served> {
  const relayed: ClientHandlers['mcp/message'] = async (params) => {
    const named = readMeta('MessageMcpRequest', params, 'ai.localix/caller')
    const caller = named.ok ? (named.value ?? null) : null
    const scope = readScope(params.params)
    if (!scope.ok) {
      return {
        error: { code: -32602, message: 'the request’s chat scope is not a fitting string' },
      }
    }
    const tools = deps.tools(caller, scope.scope, readFiles(params.params))
    return respond(tools, params.method, params.params)
  }
  const handlers: ClientHandlers = {
    'session/request_permission': async () => ({ outcome: { outcome: 'cancelled' } }),
    'mcp/message': relayed,
  }
  const connection = await deps.connect({
    transport: deps.transport,
    client: { ...CLIENT, version: deps.version },
    handlers,
  })
  if (connection.localix === null || connection.daemon?.browser !== true) {
    deps.log('localixd offers no machine browser: update it for the app’s agents')
    connection.close()
    return { served: false }
  }
  await connection.localix.request('_ai.localix/browser/serve', { serverId: deps.serverId })
  return { served: true, ended: connection.ended }
}
