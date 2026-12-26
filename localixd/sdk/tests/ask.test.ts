/**
 * One question of an application's own (`ask`), against a daemon in memory: a system session with
 * the model asked for, put in the calmest mode it offers, whose words come back; and each way it
 * comes to nothing without the agent having done a thing.
 */
import { expect, test } from 'bun:test'

import { ask } from '../src/index.js'
import type { Message } from './fake.js'
import { fakeDaemon, recordedInitializeAnswer } from './fake.js'

const S = '6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03'

const words = (text: string) => ({
  sessionUpdate: 'agent_message_chunk',
  messageId: 'm1',
  content: { type: 'text', text },
})
const idle = { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' }

interface Set {
  /** The modes the agent offers, the first of them its own choice; none, no mode at all. */
  readonly modes?: readonly string[]
  /** What the daemon says the session is; an older one says nothing. */
  readonly kind?: string | undefined
  /** What the turn does. */
  readonly turn?: readonly object[]
}

/** A daemon whose agent offers `modes` and does `turn` once it is asked. */
function daemon({ modes = ['default'], turn = [words('hel'), words('lo'), idle], ...set }: Set) {
  const kind = 'kind' in set ? set.kind : 'system'
  const mode = {
    type: 'select',
    configId: 'mode',
    category: 'mode',
    name: 'Mode',
    currentValue: modes[0],
    options: modes.map((value) => ({ name: value, value })),
  }
  const configOptions = modes.length === 0 ? [] : [mode]
  const _meta = kind === undefined ? {} : { 'ai.localix/kind': kind }
  const fake = fakeDaemon((method) => {
    if (method === 'initialize') return { result: recordedInitializeAnswer() }
    if (method === 'session/new') return { result: { sessionId: S, configOptions, _meta } }
    if (method === 'session/set_config_option') return { result: { configOptions } }
    if (method === 'session/prompt') {
      queueMicrotask(() => {
        for (const update of turn)
          fake.push({ method: 'session/update', params: { sessionId: S, update } })
      })
      return { result: { messageId: 'u1' } }
    }
    return { result: {} }
  })
  const sent = (method: string): Message[] => fake.sent.filter((one) => one['method'] === method)
  const put = (more: object = {}) =>
    ask({
      transport: fake.transport,
      client: { name: 'test', version: '0.0.0' },
      folder: '/empty',
      text: 'Fix: helo',
      ...more,
    })
  return { ...fake, asked: sent, put }
}

/** Why a question came to nothing. */
const why = (answer: Promise<string>): Promise<string> =>
  answer.then(
    (said) => `answered: ${said}`,
    (error: unknown) => String(error),
  )

const terra = () => Promise.resolve('codex-acp/terra')

test('the words of a system session come back, and its connection is closed', async () => {
  const { put, asked, closed } = daemon({})
  expect(await put({ model: terra })).toBe('hello')
  expect(asked('session/new')[0]?.['params']).toEqual({
    cwd: '/empty',
    mcpServers: [],
    configOptions: [{ configId: 'model', type: 'id', value: 'codex-acp/terra' }],
    _meta: { 'ai.localix/kind': 'system', 'ai.localix/harness': { id: 'codex-acp' } },
  })
  expect(closed()).toBe(true)
})

test('a picture goes before the words that ask about it', async () => {
  const { put, asked } = daemon({})
  await put({ pictures: [{ mimeType: 'image/jpeg', data: 'AAAA' }] })
  expect(asked('session/prompt')[0]?.['params']).toMatchObject({
    prompt: [
      { type: 'image', mimeType: 'image/jpeg', data: 'AAAA' },
      { type: 'text', text: 'Fix: helo' },
    ],
  })
})

test('the answer is told as it comes, each time whole so far', async () => {
  const { put } = daemon({})
  const heard: string[] = []
  await put({ hear: (said: string) => heard.push(said) })
  expect(heard).toEqual(['hel', 'hello'])
})

test.each([
  [['workspace-write', 'read-only', 'full'], 'read-only'],
  [['auto', 'default', 'plan'], 'default'],
  [['build', 'plan'], 'plan'],
  [
    ['https://a.example/modes#agent', 'https://a.example/modes#plan'],
    'https://a.example/modes#plan',
  ],
])('of the modes %p the calmest is set', async (modes, value) => {
  const { put, asked } = daemon({ modes })
  await put()
  expect(asked('session/set_config_option')[0]?.['params']).toMatchObject({ value })
})

test.each([[[]], [['bypass']]])('an agent with the modes %p is never told', async (modes) => {
  const { put, asked, closed } = daemon({ modes })
  expect(await why(put())).toContain('only answers')
  expect(asked('session/prompt')).toEqual([])
  expect(closed()).toBe(true)
})

test('a tool the agent reaches for ends the question', async () => {
  const turn = [{ sessionUpdate: 'tool_call_update', toolCallId: 'c1', title: 'Run rm' }]
  const { put, closed } = daemon({ turn })
  expect(await why(put())).toContain('more than answer')
  expect(closed()).toBe(true)
})

test('leave to do a thing is refused', async () => {
  const { put, push, sent } = daemon({ turn: [] })
  const answer = put()
  await new Promise((resolve) => setTimeout(resolve, 5))
  const params = {
    sessionId: S,
    title: 'Run ls',
    subject: { type: 'tool_call', toolCall: { toolCallId: 'c1', title: 'Run ls' } },
    options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }],
  }
  push({ id: 'q1', method: 'session/request_permission', params })
  for (const update of [words('hello'), idle])
    push({ method: 'session/update', params: { sessionId: S, update } })
  await answer
  const said = sent.find((one) => one['id'] === 'q1' && 'result' in one)
  expect(said?.['result']).toEqual({ outcome: { outcome: 'cancelled' } })
})

test('a daemon from before kinds has its chat taken back, and is told nothing', async () => {
  const { put, asked } = daemon({ kind: undefined })
  expect(await why(put())).toContain('OlderDaemon')
  expect(asked('session/delete')).toHaveLength(1)
  expect(asked('session/prompt')).toEqual([])
})

test('a question given up is over at once', async () => {
  const { put, closed } = daemon({ turn: [] })
  const given = new AbortController()
  const answer = put({ signal: given.signal })
  await new Promise((resolve) => setTimeout(resolve, 5))
  given.abort()
  expect(await why(answer)).toContain('given up')
  expect(closed()).toBe(true)
})
