/**
 * A commit message written by the agent: the prompt made from the staged diff and the recent
 * subjects, the reply cleaned into a message, and the one turn it takes (a session of its own,
 * no tool allowed, the last message kept, deleted after whatever happened).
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

/** A daemon that answers the turn by sending `words` (or failing the prompt) and then going idle. */
function fakeDaemon(
  words: readonly (readonly [string, string])[],
  failPrompt = false,
  made: Record<string, unknown> = { sessionId: 's1' },
) {
  const sent: Sent[] = []
  let closed = false
  let permission: unknown = null
  const connect: OnceConnect = async (options) => {
    const update = (sessionId: string, value: Record<string, unknown>): void =>
      options.notifications['session/update']({ sessionId, update: value })
    const request = async (method: string, params: Record<string, unknown>) => {
      sent.push({ method, params })
      if (method === 'session/new') return made
      if (method === 'session/prompt') {
        permission = await options.handlers['session/request_permission']({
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
    return { request, close: () => void (closed = true) }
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

  test('the turn runs in the mode that changes nothing, when the agent offers one', async () => {
    const mode = {
      configId: 'mode',
      category: 'mode',
      currentValue: 'bypassPermissions',
      options: [
        { value: 'default', name: 'Ask' },
        { value: 'plan', name: 'Plan' },
        { value: 'bypassPermissions', name: 'Auto' },
      ],
    }
    const daemon = fakeDaemon([['m1', 'feat: x']], false, {
      sessionId: 's1',
      configOptions: [mode],
    })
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
      value: 'plan',
    })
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

describe('one turn disconnect handling', () => {
  test('disconnecting before idle fails instead of hanging forever', async () => {
    let disconnect: () => void = noop
    let closed = false
    const connect: OnceConnect = async () => ({
      ended: new Promise<void>((resolve) => {
        disconnect = resolve
      }),
      request: async (method) => {
        if (method === 'session/new') return { sessionId: 's1' }
        if (method === 'session/prompt') {
          queueMicrotask(disconnect)
          return {}
        }
        return {}
      },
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
