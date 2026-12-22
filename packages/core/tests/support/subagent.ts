/**
 * A chat whose agent runs a subagent in a session of its own, as one agent's turn sent it through
 * the daemon (recorded on 2026-12-02): the updates of either session, and the chat with its
 * subagent announced and at work.
 */
import { Driver, SID } from './driver.ts'
import { pageResult } from './fixtures.ts'

export const CHILD = 'a642484ba0b2d4eda'
/** The agent's own id for the chat, as it names the sender of a message (not the daemon's). */
export const AGENT_SIDE = '1803ab05-5f95-4fe5-b3e1-78f738f7ec4e'
const PLACE = { 'ai.localix/place': { turn: '2' } }

export function on(session: string, update: Record<string, unknown>): string {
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

export const state = (value: string, extra: Record<string, unknown> = {}) => ({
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

export function message({ id, from, to, text, side }: Message) {
  return {
    sessionUpdate: 'session_message',
    messageId: id,
    senderSessionId: from,
    recipientSessionId: to,
    content: [{ type: 'text', text }],
    [side]: id,
  }
}

export const TASK = 'Reply with the single word "pong" and nothing else.'

export function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', pageResult([]))
  driver.line(on(SID, state('running')))
  return driver
}

export function launched(driver: Driver): void {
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
