/**
 * A prompt that hands another chat to the agent: an open chat's transcript is put in the part at
 * once, as text and cut to its cap from the oldest turn; a closed chat is read from the daemon
 * while the prompt is held, a later prompt waiting behind it; a refused read says so and the
 * prompt still goes.
 */
import { describe, expect, test } from 'bun:test'

import type { Item, PromptPart } from '@localix-code/contracts'
import { itemId, promptKey } from '@localix-code/contracts'

import { TEXT_CAP, transcriptText } from '../src/transcript-text.ts'
import { Driver, must, SID } from './support/driver.ts'
import { IDLE, pageResult, REPLAYED_USER, update } from './support/fixtures.ts'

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
  const sent = driver.last('session/prompt')?.params?.['prompt']
  return Array.isArray(sent) ? (sent[1] as { resource?: { text?: string } }).resource?.text : null
}

describe('a chat handed to a prompt', () => {
  test('an open chat goes at once, as plain text', () => {
    const driver = opened()
    prompt(driver, 'k1', [{ kind: 'text', text: 'go on from' }, handover(SID)])
    expect(driver.count('session/prompt')).toBe(1)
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

/** The handed-over chat's answer, its newest turns in its page. */
function read(driver: Driver, running = false): void {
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
  driver.answer('session/resume', pageResult([said, answer, ...turn]))
}

function sentText(driver: Driver): string | undefined {
  const blocks = driver.last('session/prompt')?.params?.['prompt']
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
    expect(driver.count('session/prompt')).toBe(0)
    expect(driver.last('session/resume')?.params).toEqual({
      sessionId: OTHER,
      cwd: '/w',
      mcpServers: [],
      replayFrom: { type: '_ai.localix/page', turns: 10 },
    })
    read(driver)
    expect(driver.count('session/prompt')).toBe(1)
    expect(driver.last('session/prompt')?.params?.['idempotencyKey']).toBe('k1')
    expect(sentText(driver)).toBe('You: old\nAgent: answer')
    expect(Object.keys(driver.view.open)).toEqual([SID])
    expect(driver.last('session/close')?.params).toEqual({ sessionId: OTHER })
    driver.line(IDLE())
    expect(driver.count('session/prompt')).toBe(2)
    expect(driver.last('session/prompt')?.params?.['idempotencyKey']).toBe('k2')
  })

  test('a chat with a turn running is read but left open', () => {
    const driver = opened()
    listed(driver)
    prompt(driver, 'k1', [handover(OTHER)])
    read(driver, true)
    expect(sentText(driver)).toBe('You: old\nAgent: answer')
    expect(driver.count('session/close')).toBe(0)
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

  test('a disconnect while reading a handed-over chat surfaces retry instead of sending on a dead link', () => {
    const driver = opened()
    listed(driver)
    prompt(driver, 'k1', [handover(OTHER)])
    expect(driver.count('session/prompt')).toBe(0)
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: 'dropped' })
    expect(driver.count('session/prompt')).toBe(0)
    const last = driver.view.open[SID]?.items.at(-1)
    expect(last?.kind).toBe('notice')
    expect(last && 'retry' in last ? last.retry : null).not.toBeNull()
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
