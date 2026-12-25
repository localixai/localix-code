/**
 * The connection to the daemon, made by `@localix-ai/localixd-sdk`'s `connect` over each process's
 * stdio: `initialize` with this client's capabilities and the checks of the answer are the SDK's,
 * and everything that arrives is decoded by it before the core hears of it. This adapter only
 * carries: the core's `call`, `tell` and `reply` out through the SDK, and back in as
 * events the answers, the daemon's questions (kept here until the core answers them) and its
 * notifications. A connection belongs to one process; one of an earlier process is let go.
 */
import type {
  AskMethod,
  CallError,
  DaemonAsk,
  DaemonNote,
  Effect,
  HostEvent,
  NoteMethod,
} from '@localix-code/core'
import { ASK_METHODS, callErrorOf, NOTE_METHODS } from '@localix-code/core'
import type {
  ClientCapabilities,
  ClientHandlers,
  ClientNotificationHandlers,
  Connection,
  HandlerContext,
  Implementation,
  PeerIssue,
  RpcId,
  Transport,
} from '@localix-ai/localixd-sdk'
import {
  codes,
  ConnectError,
  connect,
  METHOD_PREFIX,
  PeerError,
  RpcError,
} from '@localix-ai/localixd-sdk'

import type { Request } from './daemon-files.ts'
import { Arrival } from './link-arrival.ts'
import type { HostNotes } from './host-notes.ts'
import type { Log } from './log.ts'
import type { Toolbox } from './mcp/protocol.ts'
import { respond } from './mcp/protocol.ts'

/**
 * The transport with its end also told to `ended`: the host hears that the process's connection
 * is over (to restart it, or say so) while the SDK still delivers everything that came before.
 */
export function watched<T extends Transport>(transport: T, ended: (reason: unknown) => void): T {
  return {
    ...transport,
    start: (listener) =>
      transport.start({
        ...listener,
        end: (reason) => {
          listener.end(reason)
          ended(reason)
        },
      }),
  }
}

/** What this client can do besides ACP's base: forms and links the person answers. */
const CAPABILITIES: ClientCapabilities = { elicitation: { form: {}, url: {} } }

export interface LinkDeps {
  readonly feed: (event: HostEvent) => void
  readonly log: Log
  /** Who this client is, as `initialize` names it. */
  readonly client: Implementation
  /** What it can show besides ACP's base; forms and links the person answers when left out. */
  readonly capabilities?: ClientCapabilities
  /**
   * The tools this client serves the agent itself, as the MCP server it names in a session's
   * `mcpServers` (`{ type: 'acp' }`): the daemon relays the agent's messages to it as
   * `mcp/message`, answered here apart from the core by the tools of the server id it names (a
   * chat's own, `mcpServers` in the core). Left out, such a message is refused.
   */
  readonly mcp?: (serverId: string) => Toolbox
  /** What the host hears itself: a folder's files changed, a connection made. */
  readonly notes?: HostNotes
}

/** A question of the daemon waiting for the core's answer. */
interface Waiting {
  readonly resolve: (result: unknown) => void
  readonly reject: (error: unknown) => void
}

/** A request's runtime shape: its method's name and params, typed by the core's union. */
interface Untyped {
  request(method: string, params: unknown, options?: { signal: AbortSignal }): Promise<unknown>
  notify(method: string, params: unknown): void
}

/**
 * The key of a question by its connection and the daemon's request id: a number and a string of
 * the same digits are different ids, and a closed connection's question never meets a new one's.
 */
const keyOf = (connection: number, id: RpcId): string => `${connection}:${typeof id}:${id}`

/** What the core may ask as a connection opens, with `initialize`: it only reads. */
const AHEAD: ReadonlySet<string> = new Set(['session/resume'])

/** How long a host's request waits for a connection being made again before it fails. */
const ARRIVAL_MS = 15_000

const notConnected = (): Error => new Error('localixd is not connected')

export class DaemonLink {
  private conn: Connection | null = null
  /** The process's connection being made or made; an older one's results are let go. */
  private current = 0
  private readonly waiting = new Map<string, Waiting>()
  /** Each of the core's requests not answered yet, by its number: how to give it up. */
  private readonly calls = new Map<number, AbortController>()
  /** What the core asked for the connection about to open (`AHEAD`). */
  private readonly early: Extract<Effect, { kind: 'call' }>[] = []
  /** The host's requests made with no connection, waiting for the next one (`link-arrival.ts`). */
  private readonly arrival = new Arrival<Connection>()

  constructor(private readonly deps: LinkDeps) {}

  /**
   * Connects over a new process's stdio. Settles once the connection hands nothing more to code:
   * after its end (every message before it delivered) or once it was refused.
   */
  open(transport: Transport): Promise<void> {
    const mine = ++this.current
    this.conn = null
    const replaced = new Error('localixd connection replaced')
    for (const waiter of this.waiting.values()) waiter.reject(replaced)
    this.waiting.clear()
    for (const giveUp of this.calls.values()) giveUp.abort()
    this.calls.clear()
    const early = this.early.splice(0)
    return connect({
      transport,
      client: this.deps.client,
      capabilities: this.deps.capabilities ?? CAPABILITIES,
      handlers: this.handlers(mine),
      notifications: this.notifications(mine),
      ahead: (acp) => {
        for (const effect of early) this.ask(acp as unknown as Untyped, effect)
      },
      onIssue: (issue) => this.issue(issue),
    }).then(
      (conn) => this.connected(mine, conn),
      (error: unknown) => this.refused(mine, error),
    )
  }

  call(effect: Extract<Effect, { kind: 'call' }>): void {
    const conn = this.conn
    if (conn === null) {
      if (AHEAD.has(effect.method)) return void this.early.push(effect)
      return this.deps.log.warn(`localixd is not connected; ${effect.method} was dropped`)
    }
    const api = this.apiOf(conn, effect.method)
    if (api === null)
      return this.answer(this.current, { kind: 'error', call: effect.call, error: NONE })
    this.ask(api, effect)
  }

  private ask(api: Untyped, effect: Extract<Effect, { kind: 'call' }>): void {
    const mine = this.current
    const giveUp = new AbortController()
    this.calls.set(effect.call, giveUp)
    const done = (): boolean => this.calls.delete(effect.call)
    api.request(effect.method, effect.params, { signal: giveUp.signal }).then(
      (result) => {
        done()
        this.answer(mine, { kind: 'result', call: effect.call, result })
      },
      (failure: unknown) => {
        done()
        // Given up by the core, which forgot it: its cancellation is nothing to feed back.
        if (giveUp.signal.aborted) return
        const error = callErrorOf(failure)
        if (error !== null) this.answer(mine, { kind: 'error', call: effect.call, error })
      },
    )
  }

  /**
   * Gives up the core's request `call`: the SDK sends the daemon `$/cancel_request` for it and
   * drops its answer. The core forgot it first, so its own failure is not fed back either.
   */
  abandon(effect: Extract<Effect, { kind: 'abandon' }>): void {
    const giveUp = this.calls.get(effect.call)
    this.calls.delete(effect.call)
    giveUp?.abort()
  }

  tell(effect: Extract<Effect, { kind: 'tell' }>): void {
    const conn = this.conn
    if (conn === null)
      return this.deps.log.warn(`localixd is not connected; ${effect.method} was dropped`)
    ;(conn.acp as unknown as Untyped).notify(effect.method, effect.params)
  }

  /**
   * A request of the host's own to the daemon's extension, outside the core, typed by its
   * contract: what a host asks for its own parts (a file's text, a folder's entries, a
   * repository's status). With no connection it waits a while for the next one; rejects when
   * none comes or the daemon refuses it, or with the daemon's error.
   */
  readonly request: Request = (method, ...args) => {
    const on = (conn: Connection) => {
      const api = conn.localix
      if (api === null) return Promise.reject(new Error('localixd does not speak the extension'))
      return api.request(method, ...args)
    }
    const conn = this.conn
    return conn === null ? this.arrival.wait(ARRIVAL_MS, notConnected).then(on) : on(conn)
  }

  reply(effect: Extract<Effect, { kind: 'reply' }>): void {
    this.take(this.current, effect.ask)?.resolve(effect.result)
  }

  /** The face of the connection a method is on: the extension's own (null without it), or ACP. */
  private apiOf(conn: Connection, method: string): Untyped | null {
    const api = method.startsWith(METHOD_PREFIX) ? conn.localix : conn.acp
    // One peer under both faces, its calls typed by the core's union of methods and params.
    return api === null ? null : (api as unknown as Untyped)
  }

  private answer(mine: number, event: HostEvent): void {
    if (mine === this.current) this.deps.feed(event)
  }

  private connected(mine: number, conn: Connection): Promise<void> {
    if (mine !== this.current) conn.close()
    else {
      this.conn = conn
      this.deps.feed({ kind: 'connected', answer: conn.agent })
      this.deps.notes?.connected()
      this.arrival.arrive(conn)
    }
    return conn.ended.then(() => {
      if (this.conn === conn) this.conn = null
    })
  }

  private refused(mine: number, error: unknown): void {
    if (mine !== this.current) return
    this.arrival.fail(error instanceof Error ? error : notConnected())
    if (error instanceof ConnectError) {
      this.deps.log.warn(error.message)
      return this.deps.feed({ kind: 'refused', failure: error.failure })
    }
    this.deps.log.error(`connecting to localixd: ${describe(error)}`)
    this.deps.feed({
      kind: 'refused',
      failure: {
        kind: 'peer',
        error: new PeerError('initialize', { kind: 'cancelled', reason: error }),
      },
    })
  }

  private take(connection: number, ask: RpcId): Waiting | undefined {
    const key = keyOf(connection, ask)
    const waiting = this.waiting.get(key)
    this.waiting.delete(key)
    return waiting
  }

  /**
   * One handler per question the core answers. It waits for the core's `reply`; when
   * the daemon withdraws it, the core answers it cancelled, and one the core no longer knows is
   * given up on, which the SDK answers as cancelled.
   */
  private handlers(mine: number): ClientHandlers {
    const ask =
      (method: AskMethod) =>
      (params: unknown, ctx: HandlerContext): Promise<unknown> => {
        const id = ctx.id
        // JSON-RPC allows a request with no id of its own. Such a question could not be told from
        // another, nor withdrawn; localixd numbers each of its own.
        if (id === null)
          return Promise.reject(new RpcError(codes.invalidRequest, 'a question needs an id', null))
        return new Promise((resolve, reject) => {
          const key = keyOf(mine, id)
          this.waiting.set(key, { resolve, reject })
          ctx.signal.addEventListener(
            'abort',
            () => {
              this.answer(mine, { kind: 'withdrawn', ask: id })
              queueMicrotask(() => this.take(mine, id)?.reject(ctx.signal.reason))
            },
            { once: true },
          )
          const request = { method, params } as DaemonAsk
          this.answer(mine, { kind: 'asked', ask: id, request })
        })
      }
    // Each method's handler, typed by its method in the SDK's table; built from the core's list.
    const asks = Object.fromEntries(ASK_METHODS.map((method) => [method, ask(method)]))
    const tools = this.deps.mcp
    if (tools === undefined) return asks as unknown as ClientHandlers
    const relayed: ClientHandlers['mcp/message'] = (params) =>
      respond(tools(params.serverId), params.method, params.params)
    return { ...asks, 'mcp/message': relayed } as unknown as ClientHandlers
  }

  private notifications(mine: number): ClientNotificationHandlers {
    const note = (method: NoteMethod) => (params: unknown) =>
      this.answer(mine, { kind: 'notified', note: { method, params } as DaemonNote })
    const core = Object.fromEntries(NOTE_METHODS.map((method) => [method, note(method)]))
    const host = this.deps.notes?.handlers(() => mine === this.current) ?? {}
    return { ...core, ...host }
  }

  private issue(issue: PeerIssue): void {
    const ISSUES: {
      readonly [K in PeerIssue['kind']]: (issue: Extract<PeerIssue, { kind: K }>) => string
    } = {
      frame: (each) => `an invalid message from localixd (${each.message})`,
      response: (each) =>
        `an answer from localixd to no request (${each.id ?? '?'}): ${each.message}`,
      notification: (each) =>
        `a ${each.method} from localixd was not read: ${describe(each.error)}`,
      request: (each) => `a ${each.method} from localixd was not answered: ${describe(each.error)}`,
      unknown: (each) => `a ${each.method} from localixd is not known here: it may be newer`,
    }
    const say = ISSUES[issue.kind] as (issue: PeerIssue) => string
    this.deps.log.warn(say(issue))
  }
}

/** The extension's method on a daemon that does not speak the extension. */
const NONE: CallError = {
  code: -32601,
  message: 'localixd does not speak the extension',
  data: null,
}

/** An error's message, or a decoder's (`{ path, message }`), or the value as JSON. */
function describe(error: unknown): string {
  if (error instanceof Error) return error.message
  const found = error as { readonly path?: unknown; readonly message?: unknown } | null
  if (typeof found?.message === 'string') {
    return `${found.message} at ${typeof found.path === 'string' && found.path ? found.path : '/'}`
  }
  return JSON.stringify(error) ?? 'unknown'
}
