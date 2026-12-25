/**
 * A prompt that hands another chat to the agent: an open chat's transcript is put in the part at
 * once, as text and cut to its cap from the oldest turn; a closed chat is read from the daemon
 * while the prompt waits, a later one behind it; a refused read says so and the
 * prompt still goes.
 */
import { describe, expect, test } from 'bun:test'

import type { Item, PromptPart } from '@localix-code/contracts'
import { itemId, promptKey } from '@localix-code/contracts'

import { TEXT_CAP, transcriptText } from '../src/transcript-text.ts'
import { DaemonQueue } from './support/daemon-queue.ts'
import { Driver, must, SID } from './support/driver.ts'
import { initResult, pageResult, REPLAYED_USER, update } from './support/fixtures.ts'

const OTHER = 'chat-2'
const id = (n: number) => must(itemId(`i${n}`))

function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  const answer = update({
    sessionUpdate: 'agent_message_chunk',
    messageId: 'a1',
    content: { type: 'text', text: 'a.ts' },
  })
  driver.answer('session/resume', pageResult([REPLAYED_USER, answer]))
  return driver
}

const handover = (ref: string): PromptPart => ({
  kind: 'context',
  source: 'session',
  label: 'Earlier chat',
  text: '',
  ref,
})

function prompt(driver: Driver, key: string, parts: readonly PromptPart[]): void {
  driver.intent({ type: 'prompt', session: SID, key: must(promptKey(key)), parts })
}

/** The text of the handed-over part in the last prompt sent. */
function handed(driver: Driver): unknown {
  const sent = driver.last('_ai.localix/queue/put')?.params?.['prompt']
  return Array.isArray(sent) ? (sent[1] as { resource?: { text?: string } }).resource?.text : null
}

describe('a chat handed to a prompt', () => {
  test('an open chat goes at once, as plain text', () => {
    const driver = opened()
    prompt(driver, 'k1', [{ kind: 'text', text: 'go on from' }, handover(SID)])
    expect(driver.count('_ai.localix/queue/put')).toBe(1)
    expect(handed(driver)).toBe('You: list the files\nAgent: a.ts')
  })
})

describe('a transcript as text', () => {
  test('the text keeps the newest turns within the cap; thoughts are left out', () => {
    const items: Item[] = Array.from({ length: 400 }, (_, n): Item[] => [
      {
        kind: 'user',
        id: id(n * 3),
        parts: [{ kind: 'text', text: `q${n}` }],
        at: null,
        echo: 'confirmed',
        subagent: null,
      },
      {
        kind: 'thought',
        id: id(n * 3 + 1),
        markdown: 'hmm',
        streaming: false,
        startedAt: null,
        endedAt: null,
        subagent: null,
      },
      {
        kind: 'text',
        id: id(n * 3 + 2),
        markdown: 'é'.repeat(60),
        streaming: false,
        subagent: null,
      },
    ]).flat()
    const text = transcriptText(items)
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(TEXT_CAP)
    expect(text.endsWith(`You: q399\nAgent: ${'é'.repeat(60)}`)).toBe(true)
    expect(text).not.toContain('You: q0\n')
    expect(text).not.toContain('hmm')
  })
})

/** A line of the chat read apart. */
const other = (body: Record<string, unknown>) => ({
  jsonrpc: '2.0',
  method: 'session/update',
  params: { sessionId: OTHER, update: body },
})

/** The session list learns of the other chat, idle or with a turn running. */
function listed(driver: Driver, turn = 'idle'): void {
  driver.line({
    jsonrpc: '2.0',
    method: '_ai.localix/sessions/changed',
    params: {
      op: 'created',
      sessionId: OTHER,
      session: {
        sessionId: OTHER,
        cwd: '/w',
        updatedAt: '2026-11-29T12:00:00.000Z',
        _meta: { 'ai.localix/turn': { state: turn }, 'ai.localix/origin': 'made' },
      },
      cursor: 'Lm2pQ7xR4vNa:13',
    },
  })
}

/** The handed-over chat's answer, its newest turns in its page, and its queue when it has one. */
function read(driver: Driver, running = false, queue: object | null = null): void {
  const said = other({
    sessionUpdate: 'user_message_chunk',
    messageId: 'm1',
    content: { type: 'text', text: 'old' },
  })
  const answer = other({
    sessionUpdate: 'agent_message_chunk',
    messageId: 'a1',
    content: { type: 'text', text: 'answer' },
  })
  const turn = running ? [other({ sessionUpdate: 'state_update', state: 'running' })] : []
  const { _meta: meta, ...rest } = pageResult([said, answer, ...turn])
  const waits = queue === null ? {} : { 'ai.localix/queue': { stands: 1, ...queue } }
  driver.answer('session/resume', { ...rest, _meta: { ...meta, ...waits } })
}

function sentText(driver: Driver, key = 'k1'): string | undefined {
  const put = driver.sent().findLast((message) => message.params?.['key'] === key)
  const blocks = put?.params?.['prompt']
  return Array.isArray(blocks)
    ? (blocks[0] as { resource?: { text?: string } }).resource?.text
    : undefined
}

describe('a chat read from the daemon', () => {
  test('a closed chat is resumed apart, read, closed; a later prompt waits behind it', () => {
    const driver = opened()
    listed(driver)
    prompt(driver, 'k1', [handover(OTHER)])
    prompt(driver, 'k2', [{ kind: 'text', text: 'and then' }])
    expect(driver.count('_ai.localix/queue/put')).toBe(0)
    expect(driver.last('session/resume')?.params).toEqual({
      sessionId: OTHER,
      cwd: '/w',
      mcpServers: [],
      replayFrom: { type: '_ai.localix/page', turns: 10 },
    })
    read(driver)
    const puts = driver.sent().filter((message) => message.method === '_ai.localix/queue/put')
    expect(puts.map((message) => message.params?.['key'])).toEqual(['k1', 'k2'])
    expect(sentText(driver, 'k1')).toBe('You: old\nAgent: answer')
    expect(Object.keys(driver.view.open)).toEqual([SID])
    expect(driver.last('session/close')?.params).toEqual({ sessionId: OTHER })
  })

  test('a chat with a turn running is read but left open', () => {
    const driver = opened()
    listed(driver)
    prompt(driver, 'k1', [handover(OTHER)])
    read(driver, true)
    expect(sentText(driver)).toBe('You: old\nAgent: answer')
    expect(driver.count('session/close')).toBe(0)
  })

  test('a chat between two turns of its queue is left open: closing it would stop the next', () => {
    const prompts = [{ key: 'q', prompt: [], at: 1, state: 'waiting' }]
    for (const [queue, closed] of [
      [{ prompts }, 0],
      [{ prompts, held: { reason: 'cancelled' } }, 1],
    ] as const) {
      const driver = opened()
      listed(driver)
      prompt(driver, 'k1', [handover(OTHER)])
      read(driver, false, queue)
      expect(sentText(driver)).toBe('You: old\nAgent: answer')
      expect(driver.count('session/close')).toBe(closed)
    }
  })

  test('a refused read says so in the part, and the prompt goes', () => {
    const driver = opened()
    listed(driver)
    prompt(driver, 'k1', [handover(OTHER)])
    driver.fail('session/resume', -32602, 'Invalid params')
    expect(sentText(driver)).toBe(
      '(The chat “Earlier chat” could not be read: Refused: Invalid params.)',
    )
    expect(driver.count('session/close')).toBe(0)
    expect(
      driver
        .of('log')
        .some((effect) => 'text' in effect && effect.text.includes('could not be read')),
    ).toBe(true)
  })

  test('a chat not in the list goes at once with why', () => {
    const driver = opened()
    prompt(driver, 'k1', [handover(OTHER)])
    expect(driver.count('session/resume')).toBe(1)
    expect(sentText(driver)).toContain('not in the session list')
  })
})

describe('while such a chat is read', () => {
  test('a Stop pressed then comes after the prompt that waits for it', () => {
    const driver = opened()
    listed(driver)
    prompt(driver, 'k1', [handover(OTHER)])
    driver.intent({ type: 'cancel', session: SID })
    read(driver)
    const said = driver.sent().map((message) => message.method)
    expect(said.lastIndexOf('session/cancel')).toBeGreaterThan(
      said.lastIndexOf('_ai.localix/queue/put'),
    )
  })

  test('a disconnect loses nothing: it is read again, and the prompt goes once', () => {
    const driver = opened()
    listed(driver)
    prompt(driver, 'k1', [handover(OTHER)])
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: 'dropped' })
    expect(driver.count('_ai.localix/queue/put')).toBe(0)
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    driver.answer('session/resume', pageResult([REPLAYED_USER]))
    expect(driver.count('_ai.localix/queue/put')).toBe(0)
    expect(driver.last('session/resume')?.params?.['sessionId']).toBe(OTHER)
    read(driver)
    expect(driver.count('_ai.localix/queue/put')).toBe(1)
    expect(sentText(driver)).toBe('You: old\nAgent: answer')
  })
})

/** A line of a subagent the other chat runs. */
const theirs = (body: object) => ({ params: { sessionId: 'child-1', update: body } })

test("a subagent's work in it is not what the chat said, nor its turn", () => {
  const driver = opened()
  listed(driver)
  prompt(driver, 'k1', [handover(OTHER)])
  const chunk = { sessionUpdate: 'agent_message_chunk', messageId: 'a1' }
  const step = { sessionUpdate: 'tool_call_update', toolCallId: 'c-1', title: 'ls' }
  driver.answer(
    'session/resume',
    pageResult([
      theirs(step),
      other({ ...chunk, content: { type: 'text', text: 'answer' } }),
      theirs({ sessionUpdate: 'state_update', state: 'running' }),
    ]),
  )
  expect(sentText(driver)).toBe('Agent: answer')
  expect(driver.count('session/close')).toBe(1)
})

describe('a Stop and then a message that hands over a chat, over a dead connection', () => {
  test('the Stop is told on the next one while the chat is still read, the message after', () => {
    const driver = opened()
    listed(driver)
    const daemon = new DaemonQueue(driver)
    prompt(driver, 'a', [{ kind: 'text', text: 'a' }])
    daemon.run().down()
    driver.intent({ type: 'cancel', session: SID })
    prompt(driver, 'n', [handover(OTHER)])
    const from = driver.sent().length
    const said = () =>
      driver
        .sent()
        .slice(from)
        .flatMap(({ method }) =>
          method === 'session/cancel' || method === '_ai.localix/queue/put' ? [method] : [],
        )
    daemon.up()
    expect(said()).toEqual(['session/cancel'])
    read(driver)
    expect(said()).toEqual(['session/cancel', '_ai.localix/queue/put'])
  })
})
