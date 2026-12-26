/**
 * One question of an application's own to an agent (a text put right, a commit's message): a system
 * session (`ai.localix/kind`), listed and told to nobody, which ends with its connection. The
 * question may carry text from anywhere, so the agent only answers: it is put in a mode that does
 * nothing unasked, one that has no such mode is not asked at all, no leave is given, and a tool it
 * reaches for ends the question.
 */
import type { ConnectOptions, Connection } from './connect.js'
import { connect } from './connect.js'
import type { SignalLike } from './generated/runtime/types.js'
import type {
  InitialSessionConfigOption,
  NewSessionResponse,
  SessionConfigOption,
} from './generated/index.js'

/** The modes that do nothing unasked, as agents name them, the one that does least first. */
const CALM = ['read-only', 'ask', 'default', 'plan'] as const

/** Why there is no answer, in words for a person. */
export class NoAnswer extends Error {
  override readonly name: string = 'NoAnswer'
}

/** The localixd that runs is from before such questions: a newer one is to be installed, or started. */
export class OlderDaemon extends NoAnswer {
  override readonly name = 'OlderDaemon'
}

/** A picture the question is about, its bytes in base64. */
export interface Picture {
  readonly mimeType: string
  readonly data: string
}

export interface Question extends Pick<ConnectOptions, 'transport' | 'client'> {
  /** The folder the agent is asked in: an empty one, unless the question is about its files. */
  readonly folder: string
  readonly text: string
  /** What the text is about, put before it. An agent that sees none answers without them, or not. */
  readonly pictures?: readonly Picture[]
  /** Told the answer as it comes: all of it so far, each time. */
  readonly hear?: ((said: string) => void) | undefined
  /**
   * The model to ask, a value of the model select (`<harness>/<model>`); none, the default agent
   * with its own. Asked of the connection, as a client may keep the choice with the daemon.
   */
  readonly model?: (conn: Connection) => Promise<string | undefined>
  /** Options the session starts with, where it has them. */
  readonly options?: readonly InitialSessionConfigOption[]
  /** Gives the question up. */
  readonly signal?: SignalLike
}

const textOf = (content: unknown): string => {
  const text = (content as { text?: unknown } | null | undefined)?.text
  return typeof text === 'string' ? text : ''
}

/** What the turn has said, and its end. */
class Turn {
  private said = ''
  private asked = false
  private readonly end = Promise.withResolvers<string>()
  readonly answer = this.end.promise

  constructor(private readonly told: Question['hear']) {
    // One that failed before anybody waits for it is no unhandled error.
    this.answer.catch(() => undefined)
  }

  begin(): void {
    this.asked = true
  }

  fail(why: string): void {
    this.end.reject(new NoAnswer(why))
  }

  hear(update: { readonly sessionUpdate: string }): void {
    const { content, state } = update as { content?: unknown; state?: unknown }
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
        this.said += textOf(content)
        this.told?.(this.said)
        break
      case 'agent_message':
        if (!Array.isArray(content)) break
        this.said = content.map(textOf).join('')
        this.told?.(this.said)
        break
      case 'tool_call_update':
        this.fail('The agent tried to do more than answer')
        break
      case 'state_update':
        if (state !== 'idle' || !this.asked) break
        if (this.said.trim() === '') this.fail('The agent gave no answer')
        else this.end.resolve(this.said)
        break
      default:
    }
  }
}

/** A mode's name: some agents give it as an address that ends in it. */
const named = (value: string): string => value.slice(value.lastIndexOf('#') + 1)

/** The calmest mode the session offers and the option that sets it; none where it has none. */
function calmest(options: readonly SessionConfigOption[]) {
  const mode = options.find((option) => option.type === 'select' && option.category === 'mode')
  if (mode === undefined || mode.type !== 'select') return null
  const { options: listed } = mode as { options: readonly { value?: string; options?: unknown }[] }
  const values = listed.flatMap(({ value }) => (value === undefined ? [] : [value]))
  const value = CALM.flatMap((calm) => values.filter((one) => named(one) === calm))[0]
  return value === undefined ? null : { configId: mode.configId, value, now: mode.currentValue }
}

async function calmed(conn: Connection, session: NewSessionResponse): Promise<void> {
  const mode = calmest(session.configOptions ?? [])
  if (mode === null) throw new NoAnswer('This agent has no mode in which it only answers')
  if (mode.now === mode.value) return
  await conn.acp.request('session/set_config_option', {
    sessionId: session.sessionId,
    configId: mode.configId,
    type: 'id',
    value: mode.value,
  })
}

async function put(conn: Connection, turn: Turn, question: Question): Promise<string> {
  const model = await question.model?.(conn)
  const harness = model?.split('/')[0]
  const chosen: InitialSessionConfigOption[] =
    model === undefined ? [] : [{ configId: 'model', type: 'id', value: model }]
  const session = await conn.acp.request('session/new', {
    cwd: question.folder,
    mcpServers: [],
    configOptions: [...chosen, ...(question.options ?? [])],
    _meta: {
      'ai.localix/kind': 'system',
      ...(harness === undefined ? {} : { 'ai.localix/harness': { id: harness } }),
    },
  })
  const { sessionId } = session
  if (session._meta?.['ai.localix/kind'] !== 'system') {
    // An older daemon made a chat of it: it is taken back before anything is said in it.
    await conn.acp.request('session/delete', { sessionId }).catch(() => undefined)
    throw new OlderDaemon('The localixd that runs is too old: update it, or restart it')
  }
  await calmed(conn, session)
  if (question.signal?.aborted === true) return turn.answer
  turn.begin()
  const shown = (question.pictures ?? []).map((one) => ({ type: 'image' as const, ...one }))
  const [first, ...rest] = [...shown, { type: 'text' as const, text: question.text }] as const
  await conn.acp.request('session/prompt', {
    sessionId,
    prompt: [first, ...rest],
  })
  return turn.answer
}

/**
 * The agent's answer to `question`, asked on a connection of its own over its transport. Rejects
 * with a {@link NoAnswer} that says why there is none, or with what went wrong on the way. The
 * session ends as the connection does, answered or not.
 */
export async function ask(question: Question): Promise<string> {
  const turn = new Turn(question.hear)
  const left = () => turn.fail('The question was given up')
  if (question.signal?.aborted === true) left()
  question.signal?.addEventListener('abort', left, { once: true })
  const conn = await opened(question, turn).catch((error: unknown) => {
    question.transport.close()
    throw error
  })
  void conn.ended.then(() => turn.fail('localixd went away'))
  try {
    return await Promise.race([put(conn, turn, question), turn.answer])
  } finally {
    question.signal?.removeEventListener('abort', left)
    conn.close()
  }
}

/** The question's own connection: what is asked on it is refused, what is told is the turn's. */
const opened = (question: Question, turn: Turn): Promise<Connection> =>
  connect({
    transport: question.transport,
    client: question.client,
    handlers: {
      'session/request_permission': () => Promise.resolve({ outcome: { outcome: 'cancelled' } }),
    },
    notifications: { 'session/update': ({ update }) => turn.hear(update) },
  })
