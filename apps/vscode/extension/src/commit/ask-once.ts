/**
 * One turn of the agent that leaves nothing behind: a connection of its own to the daemon, a new
 * session, the prompt, the agent's words collected, and the session deleted and the connection
 * closed whatever happened. No tool is allowed (every permission is refused), so a turn that only
 * writes text cannot change the person's files. The reply is the agent's last message: one that
 * writes a draft and then the answer gives the answer alone. The connection is a port
 * (`OnceConnect`), so the turn is tested without a daemon.
 */

interface OnceOptions {
  readonly handlers: {
    readonly 'session/request_permission': (params: unknown) => Promise<unknown>
  }
  readonly notifications: { readonly 'session/update': (params: unknown) => void }
}

interface OnceConnection {
  request(method: string, params: Record<string, unknown>): Promise<unknown>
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
    const prompt = [{ type: 'text', text: ask.text }]
    const answer = await conn.request('session/prompt', { sessionId: id, prompt })
    // A daemon that answers the prompt before the turn ends says the end as the state going idle.
    if (field(answer, 'stopReason') === undefined) await ended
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
