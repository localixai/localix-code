/**
 * Reopening a chat whose turn ran a subagent session: the daemon's replay carries the
 * `subagent_update`s, the messages between the two sessions and the child's last state, but none
 * of the child's own steps (recorded on 2026-12-02 by resuming the chat of
 * `subagent-sessions.test.ts`). The subagent comes back ended, with its task and its report, once.
 */
import { expect, test } from 'bun:test'

import { Driver, plain, SID } from './support/driver.ts'
import { REPLAY_COMPLETE, RESUME_RESULT } from './support/fixtures.ts'

const CHILD = 'a642484ba0b2d4eda'
const AGENT_SIDE = '1803ab05-5f95-4fe5-b3e1-78f738f7ec4e'
const TASK = 'Reply with the single word "pong" and nothing else.'
const IDLE = { state: 'idle', stopReason: 'end_turn', background: [] }

function on(session: string, update: Record<string, unknown>): string {
  const place = { 'ai.localix/place': { turn: '4' } }
  return JSON.stringify({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: session,
      update: { ...update, _meta: place },
      _meta: { 'ai.localix/at': 9 },
    },
  })
}

function said(from: string, to: string, text: string, side: string): Record<string, unknown> {
  const id = `toolu_${text.length}`
  return {
    sessionUpdate: 'session_message',
    messageId: id,
    senderSessionId: from,
    recipientSessionId: to,
    content: [{ type: 'text', text }],
    [side]: id,
  }
}

/** The replay in the order the daemon sent it, before and after `replay_complete`. */
const REPLAY = [
  on(SID, {
    sessionUpdate: 'subagent_update',
    sessionId: CHILD,
    title: 'Reply pong',
    description: 'general-purpose',
    state: { state: 'running', background: [] },
  }),
  on(SID, said(AGENT_SIDE, CHILD, TASK, 'recipientMessageId')),
  on(CHILD, said(AGENT_SIDE, CHILD, TASK, 'recipientMessageId')),
  on(CHILD, said(CHILD, AGENT_SIDE, 'pong', 'recipientMessageId')),
  on(SID, said(CHILD, AGENT_SIDE, 'pong', 'senderMessageId')),
  on(SID, { sessionUpdate: 'subagent_update', sessionId: CHILD, state: IDLE }),
]
const AFTER = [
  on(SID, { sessionUpdate: 'subagent_update', sessionId: CHILD, state: IDLE }),
  on(CHILD, { sessionUpdate: 'state_update', ...IDLE }),
  on(SID, { sessionUpdate: 'state_update', state: 'idle', background: [] }),
]

test('a reopened chat shows its ended subagent session with its task and report, once', () => {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  for (const line of REPLAY) driver.line(line)
  driver.line(REPLAY_COMPLETE)
  driver.answer('session/resume', RESUME_RESULT)
  for (const line of AFTER) driver.line(line)
  const session = driver.view.open[SID]
  expect(plain(session?.subagents)).toMatchObject([
    { id: CHILD, title: 'Reply pong', phase: 'done', report: 'pong', parent: null },
  ])
  const own = (session?.items ?? []).filter((item) => item.subagent === CHILD)
  expect(own).toHaveLength(1)
  expect(own[0]).toMatchObject({ kind: 'user', parts: [{ kind: 'text', text: TASK }] })
  expect(session?.turn.state).toBe('idle')
})
