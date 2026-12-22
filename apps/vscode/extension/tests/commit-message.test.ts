/**
 * A commit message written by the agent: the prompt made from the staged diff and the recent
 * subjects, the reply cleaned into a message, and the one turn it takes (a session of its own,
 * in a mode that only reads, no tool allowed, the last message kept, deleted after whatever
 * happened).
 */
import { describe, expect, test } from 'bun:test'

import { askOnce } from '../src/commit/ask-once.ts'
import type { OnceConnect } from '../src/commit/ask-once.ts'
import { commitPrompt, messageOf, MAX_DIFF } from '../src/commit/commit-prompt.ts'

describe('the prompt', () => {
  test("the person's own rules come first and win over the repository's style", () => {
    const prompt = commitPrompt({
      diff: 'd',
      recent: ['add a thing'],
      staged: true,
      rules: 'Conventional Commits; the ticket from the branch name in brackets.',
    })
    const rules = prompt.indexOf('Conventional Commits; the ticket')
    expect(rules).toBeGreaterThan(-1)
    expect(rules).toBeLessThan(prompt.indexOf('add a thing'))
    expect(prompt).toContain('these rules win')
  })

  test('blank rules add nothing', () => {
    const plain = commitPrompt({ diff: 'd', recent: [], staged: true })
    expect(commitPrompt({ diff: 'd', recent: [], staged: true, rules: '  \n ' })).toBe(plain)
  })

  test('carries the diff, the recent subjects for their style, and asks for the message alone', () => {
    const prompt = commitPrompt({
      diff: '+a\n-b',
      recent: ['fix(cart): x', 'feat: y'],
      staged: true,
    })
    expect(prompt).toContain('staged changes')
    expect(prompt).toContain('fix(cart): x\nfeat: y')
    expect(prompt).toContain('```diff\n+a\n-b\n```')
    expect(prompt).toContain('Reply with the commit message only')
  })

  test('says when it describes every change because none is staged', () => {
    expect(commitPrompt({ diff: 'd', recent: [], staged: false })).toContain('uncommitted changes')
  })

  test('a huge diff is cut, and the prompt says so', () => {
    const prompt = commitPrompt({ diff: 'x'.repeat(MAX_DIFF * 2), recent: [], staged: true })
    expect(prompt.length).toBeLessThan(MAX_DIFF + 2_000)
    expect(prompt).toContain('cut')
  })
})

describe('the reply', () => {
  test('is the message, without a fence, a label or blank edges', () => {
    expect(messageOf('```\nfeat: a\n\nbody\n```')).toBe('feat: a\n\nbody')
    expect(messageOf('Commit message:\nfix: b')).toBe('fix: b')
    expect(messageOf('  docs: c  \n')).toBe('docs: c')
    expect(messageOf('   ')).toBeNull()
  })
})

interface Sent {
  readonly method: string
  readonly params: Record<string, unknown>
}

/** The answer to `session/new` of an agent in the mode `current`, offering `values`. */
const madeIn = (current: string, values: readonly string[]) => ({
  sessionId: 's1',
  configOptions: [
    {
      configId: 'mode',
      category: 'mode',
      currentValue: current,
      options: values.map((value) => ({ value, name: value })),
    },
  ],
})
const IN_PLAN = madeIn('plan', ['default', 'plan'])

/** `made` with its option's values in a group. */
const grouped = (made: ReturnType<typeof madeIn>) => ({
  ...made,
  configOptions: made.configOptions.map((option) => ({
    ...option,
    options: [{ groupId: 'all', name: 'All', options: option.options }],
  })),
})

/** `made` with its option of the category `category`; undefined: of none. */
const inCategory = (made: ReturnType<typeof madeIn>, category?: string) => ({
  ...made,
  configOptions: made.configOptions.map(({ category: _was, ...option }) =>
    category === undefined ? option : { ...option, category },
  ),
})

/** What the turn gives the connection, called with messages cut to what it reads. */
interface Untyped {
  readonly handlers: {
    readonly 'session/request_permission': (params: unknown) => Promise<unknown>
  }
  readonly notifications: { readonly 'session/update': (params: unknown) => void }
}

/** A connection's requests, answered by `request`. */
const acpOf = (request: (method: string, params: Record<string, unknown>) => Promise<unknown>) => ({
  acp: { request } as unknown as Awaited<ReturnType<OnceConnect>>['acp'],
})
const forever = new Promise<never>(() => undefined)

/** A daemon that answers the turn by sending `words` (or failing the prompt) and then going idle. */
function fakeDaemon(
  words: readonly (readonly [string, string])[],
  failPrompt = false,
  made: Record<string, unknown> = IN_PLAN,
) {
  const sent: Sent[] = []
  let closed = false
  let permission: unknown = null
  const connect: OnceConnect = async (options) => {
    const { handlers, notifications } = options as unknown as Untyped
    const update = (sessionId: string, value: Record<string, unknown>): void =>
      notifications['session/update']({ sessionId, update: value })
    const request = async (method: string, params: Record<string, unknown>) => {
      sent.push({ method, params })
      if (method === 'session/new') return made
      if (method === 'session/prompt') {
        permission = await handlers['session/request_permission']({
          sessionId: 's1',
          options: [{ optionId: 'ok', kind: 'allow_once', name: 'Allow' }],
          toolCall: { toolCallId: 't' },
        })
        if (failPrompt) throw new Error('the agent fell over')
        update('other', {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'NO' },
        })
        for (const [messageId, text] of words) {
          const content = { type: 'text', text }
          update('s1', { sessionUpdate: 'agent_message_chunk', messageId, content })
        }
        update('s1', { sessionUpdate: 'state_update', state: 'idle' })
        return { stopReason: 'end_turn' }
      }
      return {}
    }
    return { ...acpOf(request), ended: forever, close: () => void (closed = true) }
  }
  return {
    connect,
    sent,
    closed: () => closed,
    permission: () => permission,
  }
}

describe('one turn of its own', () => {
  test('sends the prompt in a new session, returns its words alone, then deletes it', async () => {
    const daemon = fakeDaemon([
      ['m1', 'feat: '],
      ['m1', 'promo codes'],
    ])
    const reply = await askOnce(daemon.connect, { cwd: '/shop', text: 'write it' })
    expect(reply).toBe('feat: promo codes')
    expect(daemon.sent.map((s) => s.method)).toEqual([
      'session/new',
      'session/prompt',
      'session/delete',
    ])
    expect(daemon.sent[0]?.params).toMatchObject({ cwd: '/shop', mcpServers: [] })
    expect(daemon.sent[2]?.params).toEqual({ sessionId: 's1' })
    expect(daemon.closed()).toBe(true)
  })

  test('a second message replaces the first: the reply is the last one alone', async () => {
    const daemon = fakeDaemon([
      ['m1', 'feat: a first try'],
      ['m2', 'feat: promo codes'],
    ])
    expect(await askOnce(daemon.connect, { cwd: '/shop', text: 't' })).toBe('feat: promo codes')
  })

  test('the turn runs in the mode that changes nothing: Plan, else one that only reads', async () => {
    for (const [made, value] of [
      [madeIn('bypass', ['default', 'plan', 'bypass']), 'plan'],
      [madeIn('agent', ['read-only', 'workspace-write', 'agent', 'full-access']), 'read-only'],
      [madeIn('agent', ['read-only', 'plan', 'agent']), 'plan'],
      [grouped(madeIn('code', ['code', 'plan'])), 'plan'],
      // A category is not owed: the option is then known by its id, as localixd knows it.
      [inCategory(madeIn('code', ['code', 'plan'])), 'plan'],
    ] as const) {
      const daemon = fakeDaemon([['m1', 'feat: x']], false, made)
      await askOnce(daemon.connect, { cwd: '/shop', text: 't' })
      expect(daemon.sent.map((s) => s.method)).toEqual([
        'session/new',
        'session/set_config_option',
        'session/prompt',
        'session/delete',
      ])
      expect(daemon.sent[1]?.params).toEqual({
        sessionId: 's1',
        configId: 'mode',
        type: 'id',
        value,
      })
    }
  })

  test('an agent with no mode that only reads is not asked, and the person is told', async () => {
    for (const made of [
      madeIn('code', ['ask', 'code']),
      inCategory(madeIn('code', ['code', 'plan']), 'other'),
      { sessionId: 's1' },
    ]) {
      const daemon = fakeDaemon([['m1', 'feat: x']], false, made)
      const refused = await askOnce(daemon.connect, { cwd: '/shop', text: 't' }).then(
        () => 'it was asked',
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      )
      expect(refused).toContain('no mode that only reads')
      expect(daemon.sent.map((s) => s.method)).toEqual(['session/new', 'session/delete'])
      expect(daemon.closed()).toBe(true)
    }
  })

  test('no tool is allowed: a permission is refused', async () => {
    const daemon = fakeDaemon([['m1', 'x']])
    await askOnce(daemon.connect, { cwd: '/shop', text: 't' })
    expect(daemon.permission()).toEqual({ outcome: { outcome: 'cancelled' } })
  })

  test('a failed turn still deletes its session and closes the connection', async () => {
    const daemon = fakeDaemon([], true)
    const failed = await askOnce(daemon.connect, { cwd: '/shop', text: 't' }).then(
      () => null,
      (error: unknown) => error,
    )
    expect(String(failed)).toContain('the agent fell over')
    expect(daemon.sent.at(-1)).toEqual({ method: 'session/delete', params: { sessionId: 's1' } })
    expect(daemon.closed()).toBe(true)
  })
})

const noop = (): void => undefined

/** A daemon that answers the prompt at once, and runs the turn after. */
const answersFirst: OnceConnect = async (options) => {
  const { notifications } = options as unknown as Untyped
  const tell = (update: Record<string, unknown>): void =>
    notifications['session/update']({ sessionId: 's1', update })
  const turn = (): void => {
    tell({ sessionUpdate: 'state_update', state: 'running' })
    const content = { type: 'text', text: 'feat: promo codes' }
    tell({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content })
    tell({ sessionUpdate: 'state_update', state: 'idle' })
  }
  return {
    ...acpOf(async (method) => {
      if (method === 'session/new') return IN_PLAN
      if (method === 'session/prompt') setTimeout(turn, 0)
      return {}
    }),
    ended: forever,
    close: noop,
  }
}

describe('a turn whose prompt is answered before it ends', () => {
  test('is waited for: the reply is whole once the session is idle', async () => {
    expect(await askOnce(answersFirst, { cwd: '/shop', text: 't' })).toBe('feat: promo codes')
  })

  test('disconnecting before idle fails instead of hanging forever', async () => {
    let disconnect: () => void = noop
    let closed = false
    const connect: OnceConnect = async () => ({
      ended: new Promise<void>((resolve) => {
        disconnect = resolve
      }),
      ...acpOf(async (method) => {
        if (method === 'session/new') return IN_PLAN
        if (method === 'session/prompt') queueMicrotask(disconnect)
        return {}
      }),
      close: () => {
        closed = true
      },
    })
    const failed = await askOnce(connect, { cwd: '/shop', text: 't' }).then(
      () => null,
      (error: unknown) => error,
    )
    expect(String(failed)).toContain('disconnected')
    expect(closed).toBe(true)
  })
})
