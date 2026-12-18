/**
 * One turn of the agent that leaves nothing behind: a connection of its own to the daemon, a new
 * session, the prompt, the agent's words collected, and the session deleted and the connection
 * closed whatever happened. No tool is allowed (every permission is refused), so a turn that only
 * writes text cannot change the person's files; and since an agent in a mode that runs without
 * asking never asks, the turn runs in the agent's Plan mode, which reads and changes nothing,
 * whenever the agent offers it. The reply is the agent's last message: one that
 * writes a draft and then the answer gives the answer alone. The connection is a port
 * (`OnceConnect`), so the turn is tested without a daemon.
 */
import type { SetSessionConfigOptionRequest } from '@localix-ai/localixd-sdk'

interface OnceOptions {
  readonly handlers: {
    readonly 'session/request_permission': (params: unknown) => Promise<unknown>
  }
  readonly notifications: { readonly 'session/update': (params: unknown) => void }
}

interface OnceConnection {
  request(method: string, params: Record<string, unknown>): Promise<unknown>
  readonly ended?: Promise<unknown>
  close(): void
}

export type OnceConnect = (options: OnceOptions) => Promise<OnceConnection>

export interface OnceAsk {
  readonly cwd: string
  readonly text: string
  /** Told when the session could not be deleted after the turn. */
  readonly log?: (text: string) => void
}

const REFUSED = { outcome: { outcome: 'cancelled' } }

const nothing = (): void => undefined

type Fields = Readonly<Record<string, unknown>>

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const field = (value: unknown, key: string): unknown => (isFields(value) ? value[key] : undefined)

const textOf = (content: unknown): string => {
  const text = field(content, 'text')
  return typeof text === 'string' ? text : ''
}

/** The value that sets an agent's mode to Plan, when its `session/new` offers one. */
const PLAN = 'plan'

/** The option of `session/new` that sets the mode, when it offers Plan and is not on it. */
function planOption(made: unknown): string | null {
  const list = field(made, 'configOptions')
  if (!Array.isArray(list)) return null
  const mode = list.find((o: unknown) => field(o, 'category') === 'mode')
  const id = field(mode, 'configId')
  const values = field(mode, 'options')
  if (typeof id !== 'string' || !Array.isArray(values)) return null
  const flat = values.flatMap((v: unknown) => {
    const group = field(v, 'options')
    return Array.isArray(group) ? group : [v]
  })
  const offered = flat.some((v: unknown) => field(v, 'value') === PLAN)
  return offered && field(mode, 'currentValue') !== PLAN ? id : null
}

export async function askOnce(connect: OnceConnect, ask: OnceAsk): Promise<string> {
  let session: string | null = null
  let message: unknown = null
  let words = ''
  let idle: () => void = nothing
  const ended = new Promise<void>((resolve) => {
    idle = resolve
  })
  const conn = await connect({
    handlers: { 'session/request_permission': async () => REFUSED },
    notifications: {
      'session/update': (params) => {
        if (session === null || field(params, 'sessionId') !== session) return
        const update = field(params, 'update')
        const kind = field(update, 'sessionUpdate')
        if (kind === 'agent_message_chunk') {
          const id = field(update, 'messageId')
          if (id !== message) words = ''
          message = id
          words += textOf(field(update, 'content'))
        }
        if (kind === 'state_update' && field(update, 'state') === 'idle') idle()
      },
    },
  })
  try {
    const made = await conn.request('session/new', { cwd: ask.cwd, mcpServers: [] })
    const id = field(made, 'sessionId')
    if (typeof id !== 'string') throw new Error('localixd did not start a session')
    session = id
    const mode = planOption(made)
    if (mode !== null) {
      const plan: SetSessionConfigOptionRequest = {
        sessionId: id,
        configId: mode,
        type: 'id',
        value: PLAN,
      }
      await conn.request('session/set_config_option', plan)
    }
    const prompt = [{ type: 'text', text: ask.text }]
    const answer = await conn.request('session/prompt', { sessionId: id, prompt })
    // A daemon that answers the prompt before the turn ends says the end as the state going idle;
    // if the connection drops before idle arrives, fail instead of hanging forever.
    if (field(answer, 'stopReason') === undefined) {
      await (conn.ended === undefined
        ? ended
        : Promise.race([
            ended,
            conn.ended.then(() => {
              throw new Error('localixd disconnected before finishing the commit message')
            }),
          ]))
    }
    return words
  } finally {
    if (session !== null) {
      await conn.request('session/delete', { sessionId: session }).catch((error: unknown) => {
        ask.log?.(`The commit message's session was not deleted: ${String(error)}`)
      })
    }
    conn.close()
  }
}
