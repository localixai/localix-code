/**
 * Subagents as ACP v2 sessions, as one agent's turn sent them through the daemon (recorded on
 * 2026-12-02): a `subagent_update` on the open chat announces a child session; the child's own
 * updates become the subagent's items in that chat; its task and its report are the messages
 * between the two; its phase follows its state, never the chat's turn; a question it asks is
 * the chat's; Stop is `session/cancel` on the child.
 */
import { describe, expect, test } from 'bun:test'

import { Driver, plain, SID } from './support/driver.ts'
import { REPLAY_COMPLETE, RESUME_RESULT } from './support/fixtures.ts'

const CHILD = 'a642484ba0b2d4eda'
/** The agent's own id for the chat, as it names the sender of a message (not the daemon's). */
const AGENT_SIDE = '1803ab05-5f95-4fe5-b3e1-78f738f7ec4e'
const PLACE = { 'ai.localix/place': { turn: '2' } }

function on(session: string, update: Record<string, unknown>): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: session,
      update: { ...update, _meta: PLACE },
      _meta: { 'ai.localix/at': 7 },
    },
  })
}

const state = (value: string, extra: Record<string, unknown> = {}) => ({
  sessionUpdate: 'state_update',
  state: value,
  background: [],
  ...extra,
})

interface Message {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly text: string
  /** Which side's message id the copy carries: the parent's copy and the child's differ. */
  readonly side: 'senderMessageId' | 'recipientMessageId'
}

function message({ id, from, to, text, side }: Message) {
  return {
    sessionUpdate: 'session_message',
    messageId: id,
    senderSessionId: from,
    recipientSessionId: to,
    content: [{ type: 'text', text }],
    [side]: id,
  }
}

const TASK = 'Reply with the single word "pong" and nothing else.'

function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.line(REPLAY_COMPLETE)
  driver.answer('session/resume', RESUME_RESULT)
  driver.line(on(SID, state('running')))
  return driver
}

function launched(driver: Driver): void {
  driver.line(
    on(SID, {
      sessionUpdate: 'subagent_update',
      sessionId: CHILD,
      title: 'Reply pong',
      description: 'general-purpose',
      capabilities: { cancel: {} },
      state: { state: 'running', background: [] },
    }),
  )
  driver.line(on(CHILD, state('running')))
  const task = message({
    id: 'toolu_task',
    from: AGENT_SIDE,
    to: CHILD,
    text: TASK,
    side: 'recipientMessageId',
  })
  driver.line(on(SID, task))
  driver.line(on(CHILD, { ...task, senderMessageId: 'toolu_task', recipientMessageId: undefined }))
}

function finished(driver: Driver): void {
  const report = message({
    id: 'toolu_report',
    from: CHILD,
    to: AGENT_SIDE,
    text: 'pong',
    side: 'recipientMessageId',
  })
  driver.line(on(CHILD, report))
  driver.line(on(SID, { ...report, senderMessageId: 'toolu_report' }))
  driver.line(
    on(SID, {
      sessionUpdate: 'subagent_update',
      sessionId: CHILD,
      state: { state: 'idle', stopReason: 'end_turn', background: [] },
    }),
  )
  driver.line(on(CHILD, state('idle', { stopReason: 'end_turn' })))
}

const subagents = (driver: Driver) =>
  plain(driver.view.open[SID]?.subagents) as Record<string, unknown>[]
const itemsOf = (driver: Driver, subagent: string | null) =>
  (driver.view.open[SID]?.items ?? []).filter((item) => item.subagent === subagent)

describe('subagent sessions', () => {
  test("its report counts though only the chat's copy of it comes", () => {
    const driver = opened()
    launched(driver)
    const report = message({
      id: 'toolu_report',
      from: CHILD,
      to: SID,
      text: 'pong',
      side: 'senderMessageId',
    })
    driver.line(on(SID, report))
    expect(subagents(driver)[0]).toMatchObject({ report: 'pong' })
    expect(itemsOf(driver, null).some((item) => JSON.stringify(item).includes('pong'))).toBe(false)
  })

  test('a subagent_update announces the child as a subagent of the open chat', () => {
    const driver = opened()
    launched(driver)
    expect(subagents(driver)).toMatchObject([
      {
        id: CHILD,
        name: 'general-purpose',
        title: 'Reply pong',
        phase: 'running',
        parent: null,
        stop: 'session',
        startedAt: 7,
        endedAt: null,
        report: null,
      },
    ])
  })

  test('its task is its first item, its report is the one it sent back, once each', () => {
    const driver = opened()
    launched(driver)
    finished(driver)
    const own = itemsOf(driver, CHILD)
    expect(own).toHaveLength(1)
    expect(own[0]).toMatchObject({ kind: 'user', parts: [{ kind: 'text', text: TASK }] })
    expect(subagents(driver)[0]).toMatchObject({ phase: 'done', report: 'pong', endedAt: 7 })
    expect(itemsOf(driver, null).some((item) => item.kind === 'user')).toBe(false)
  })

  test("the child's state moves the subagent, never the chat's turn", () => {
    const driver = opened()
    launched(driver)
    finished(driver)
    expect(driver.view.open[SID]?.turn.state).toBe('running')
    driver.line(on(SID, state('idle', { stopReason: 'end_turn' })))
    expect(driver.view.open[SID]?.turn.state).toBe('idle')
  })

  test("the child's own text and tool calls are the subagent's items", () => {
    const driver = opened()
    launched(driver)
    driver.line(
      on(CHILD, {
        sessionUpdate: 'agent_message_chunk',
        messageId: 'm1',
        content: { type: 'text', text: 'looking' },
      }),
    )
    driver.line(
      on(CHILD, {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'read-1',
        title: 'Read a.ts',
        status: 'completed',
      }),
    )
    const own = itemsOf(driver, CHILD).map((item) => item.kind)
    expect(own).toEqual(['user', 'text', 'tool'])
  })
})

describe('subagent sessions: nesting, questions, Stop', () => {
  test('a nested subagent names the child that announced it', () => {
    const driver = opened()
    launched(driver)
    driver.line(
      on(CHILD, {
        sessionUpdate: 'subagent_update',
        sessionId: 'grandchild',
        title: 'Deeper',
        description: 'explore',
        state: { state: 'running', background: [] },
      }),
    )
    expect(subagents(driver)[1]).toMatchObject({ id: 'grandchild', parent: CHILD, stop: 'none' })
  })

  test("a question the child asks is the chat's, its tool call the subagent's", () => {
    const driver = opened()
    launched(driver)
    driver.line({
      jsonrpc: '2.0',
      id: 51,
      method: 'session/request_permission',
      params: {
        sessionId: CHILD,
        title: 'Run ls',
        subject: { type: 'tool_call', toolCall: { toolCallId: 'ls-1', title: 'Run ls' } },
        options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
      },
    })
    expect(driver.view.open[SID]?.asks).toHaveLength(1)
    expect(subagents(driver)[0]).toMatchObject({ phase: 'waiting' })
    const tool = itemsOf(driver, CHILD).find((item) => item.kind === 'tool')
    expect(tool).toMatchObject({ title: 'Run ls' })
  })

  test('Stop is session/cancel on the child, and only while it runs', () => {
    const driver = opened()
    launched(driver)
    driver.intent({ type: 'subagent.stop', session: SID, subagent: CHILD })
    expect(driver.last('session/cancel')?.params).toEqual({ sessionId: CHILD })
    finished(driver)
    driver.intent({ type: 'subagent.stop', session: SID, subagent: CHILD })
    expect(driver.count('session/cancel')).toBe(1)
  })
})
