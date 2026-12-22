/**
 * One turn of the agent that leaves nothing behind: a connection of its own to the daemon, a new
 * session, the prompt, the agent's words collected, and the session deleted and the connection
 * closed whatever happened. The turn runs only in a mode of the agent's that reads and changes
 * nothing (Plan, or a read-only one), since an agent in another mode may run tools without asking;
 * an agent that offers none is sent nothing. In that mode every permission it asks is refused. The
 * reply is the agent's last message: one that
 * writes a draft and then the answer gives the answer alone. The connection is a port
 * (`OnceConnect`), so the turn is tested without a daemon.
 */
import type {
  Connection,
  ConnectOptions,
  NewSessionResponse,
  SessionConfigOption,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
} from '@localix-ai/localixd-sdk'
import { isKnownSessionUpdate } from '@localix-ai/localixd-sdk'

/** The SDK's own connection, as far as one turn needs it. */
export type OnceConnect = (
  options: Pick<ConnectOptions, 'handlers' | 'notifications'>,
) => Promise<Pick<Connection, 'acp' | 'ended' | 'close'>>

export interface OnceAsk {
  readonly cwd: string
  readonly text: string
  /** Told when the session could not be deleted after the turn. */
  readonly log?: (text: string) => void
}

const REFUSED = { outcome: { outcome: 'cancelled' } } as const

const nothing = (): void => undefined

/** The modes that read and change nothing, as agents name them, the first offered taken. */
const READS_ONLY = ['plan', 'read-only'] as const

/** Whether `option` is the choice of a mode, by localixd's rule: the one marked so, or one named so
 *  with no category, which an agent need not give. */
const isMode = ({ category = null, configId }: SessionConfigOption): boolean =>
  category === 'mode' || (category === null && configId === 'mode')

/**
 * The step to a mode that only reads, by what `session/new` offers: none to take (`null`) when the
 * session is in one, else the option to set and its value. Throws when the agent offers none.
 */
function readingOnly({
  configOptions = [],
}: NewSessionResponse): { readonly configId: string; readonly value: string } | null {
  const mode = configOptions.find(isMode)
  if (READS_ONLY.some((reads) => reads === mode?.currentValue)) return null
  const listed: readonly (SessionConfigSelectOption | SessionConfigSelectGroup)[] = Array.isArray(
    mode?.options,
  )
    ? mode.options
    : []
  const offered = listed.flatMap((one) => (Array.isArray(one.options) ? one.options : [one]))
  const value = READS_ONLY.find((reads) => offered.some((one) => one.value === reads))
  if (mode === undefined || value === undefined)
    throw new Error('the agent has no mode that only reads, so nothing was sent to it')
  return { configId: mode.configId, value }
}

export async function askOnce(connect: OnceConnect, ask: OnceAsk): Promise<string> {
  let session: string | null = null
  let message: string | null = null
  let words = ''
  let idle: () => void = nothing
  const ended = new Promise<void>((resolve) => {
    idle = resolve
  })
  const conn = await connect({
    handlers: { 'session/request_permission': async () => REFUSED },
    notifications: {
      'session/update': ({ sessionId, update }) => {
        if (sessionId !== session || !isKnownSessionUpdate(update)) return
        if (update.sessionUpdate === 'agent_message_chunk') {
          const { messageId, content } = update
          if (messageId !== message) words = ''
          message = messageId
          words += typeof content.text === 'string' ? content.text : ''
        }
        if (update.sessionUpdate === 'state_update') {
          const { state } = update
          if (state === 'idle') idle()
        }
      },
    },
  })
  try {
    const made = await conn.acp.request('session/new', { cwd: ask.cwd, mcpServers: [] })
    const { sessionId } = made
    session = sessionId
    const mode = readingOnly(made)
    if (mode !== null)
      await conn.acp.request('session/set_config_option', { sessionId, type: 'id', ...mode })
    const answer = await conn.acp.request('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: ask.text }],
    })
    // A daemon that answers the prompt before the turn ends says the end as the state going idle;
    // if the connection drops before idle arrives, fail instead of hanging forever.
    if (answer['stopReason'] === undefined) {
      const lost = conn.ended.then(() => {
        throw new Error('localixd disconnected before finishing the commit message')
      })
      await Promise.race([ended, lost])
    }
    return words
  } finally {
    if (session !== null) {
      await conn.acp.request('session/delete', { sessionId: session }).catch((error: unknown) => {
        ask.log?.(`The commit message's session was not deleted: ${String(error)}`)
      })
    }
    conn.close()
  }
}
