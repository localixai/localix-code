/** The dock is not drawn again for each word an agent streams, and is when the turn ends. */
import { expect, test } from 'bun:test'

import type { SessionView } from '@localix-code/contracts'
import { itemId, sessionId } from '@localix-code/contracts'

import { type DockProps, sameDock } from '../src/dock/dock.tsx'
import { beginCall, endCall, passOver, silenceCall } from '../src/voice/call.ts'

test('sameDock ignores streaming session.items updates while a turn is running', () => {
  const sid = sessionId('s1')
  const iid = itemId('i1')
  expect(sid).not.toBeNull()
  expect(iid).not.toBeNull()
  if (!sid || !iid) return
  const baseSession: SessionView = {
    id: sid,
    title: 'Chat',
    cwd: '/repo',
    harness: null,
    open: 'live',
    turn: { state: 'running', since: 1, stopReason: null },
    items: [{ kind: 'text', id: iid, markdown: 'hi', streaming: true, subagent: null }],
    asks: [],
    options: [],
    commands: [],
    plan: [],
    usage: null,
    history: 'complete',
    queue: [],
    queueHeld: null,
    suggestions: [],
    subagents: [],
    background: [],
  }
  const baseProps = {
    session: baseSession,
    settings: { enterSends: true } as DockProps['settings'],
    harnesses: [],
    limits: [],
    signedIn: {},
    workspace: {} as DockProps['workspace'],
  } as DockProps

  // Streaming chunk mutates `session.items`: Dock skips redrawing while running.
  const streamed: DockProps = {
    ...baseProps,
    session: {
      ...baseSession,
      items: [{ kind: 'text', id: iid, markdown: 'hi there', streaming: true, subagent: null }],
    },
  }
  expect(sameDock(baseProps, streamed)).toBe(true)

  // Turn finishing or a new queue entry triggers a redraw.
  const ended: DockProps = {
    ...streamed,
    session: { ...streamed.session, turn: { state: 'idle', since: 2, stopReason: 'end_turn' } },
  }
  expect(sameDock(streamed, ended)).toBe(false)
})

test('on a call it is drawn once more, as the opening of the answer is whole and can be said', () => {
  const id = sessionId('s2')
  const item = itemId('i2')
  if (!id || !item) throw new Error('no ids')
  const asks: readonly never[] = []
  const at = (markdown: string): DockProps =>
    ({
      session: {
        id,
        turn: { state: 'running', since: 1, stopReason: null },
        items: [{ kind: 'text', id: item, markdown, streaming: true, subagent: null }],
        asks,
      },
    }) as unknown as DockProps
  const [begun, whole, more] = ['Saved. Nothing', 'Saved.\n\nThe', 'Saved.\n\nThe rest'].map(at)
  if (!begun || !whole || !more) throw new Error('no props')
  // With no call, on another chat's, and on one whose answers are not heard, nothing is said.
  expect(sameDock(begun, whole)).toBe(true)
  beginCall(id)
  expect(sameDock(begun, at('Saved. Nothing is'))).toBe(true)
  expect(sameDock(begun, whole)).toBe(false)
  passOver(item)
  expect(sameDock(whole, more)).toBe(true)
  expect(sameDock(begun, more)).toBe(true)
  passOver(null)
  silenceCall(true)
  expect(sameDock(begun, whole)).toBe(true)
  endCall()
})
