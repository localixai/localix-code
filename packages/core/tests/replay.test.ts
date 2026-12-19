/**
 * Atomic replay buffering: replayed updates are held while a session is opening or replaying so
 * historical turns never stream across the UI one patch at a time; on `replay_complete` (or
 * `session/resume` when no `replay_complete` was sent) they fold in one scratch pass and commit
 * as a single `session.open` op. Incremental resumes keep prior items; failures and disconnects
 * drop buffered updates cleanly.
 */
import { describe, expect, test } from 'bun:test'

import type { ViewOp } from '@localix-code/contracts'

import { Driver, plain, SID } from './support/driver.ts'
import {
  ANSWER_CHUNK,
  IDLE,
  initResult,
  REPLAY_COMPLETE,
  REPLAYED_USER,
  RESUME_RESULT,
  RUNNING,
  update,
} from './support/fixtures.ts'

function opsOf(effects: ReturnType<Driver['line']>): ViewOp[] {
  return effects.flatMap((effect) =>
    effect.kind === 'post' && effect.view === null && effect.message.type === 'ops'
      ? [...effect.message.ops]
      : [],
  )
}

describe('atomic replay buffering', () => {
  test('buffers cold-open updates silently and commits one session.open op on replay_complete', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    const firstOps = opsOf(driver.line(REPLAYED_USER))
    expect(firstOps).toEqual([{ op: 'session.meta', id: SID, meta: { open: 'replaying' } }])
    expect(opsOf(driver.line(RUNNING))).toEqual([])
    expect(opsOf(driver.line(ANSWER_CHUNK))).toEqual([])
    expect(
      opsOf(
        driver.line(
          update({
            sessionUpdate: 'agent_message_chunk',
            messageId: 'lxd1-m2',
            content: { type: 'text', text: ' More text.' },
          }),
        ),
      ),
    ).toEqual([])
    expect(opsOf(driver.line(IDLE()))).toEqual([])
    expect(driver.view.open[SID]?.items).toEqual([])
    expect(driver.view.open[SID]?.turn.state).toBe('idle')

    const commitOps = opsOf(driver.line(REPLAY_COMPLETE))
    expect(commitOps).toHaveLength(1)
    expect(commitOps[0]?.op).toBe('session.open')
    const session = driver.view.open[SID]
    expect(session?.open).toBe('live')
    expect(session?.history).toBe('more')
    expect(plain(session?.items)).toEqual([
      {
        kind: 'user',
        id: 'lxd1-m3',
        parts: [{ kind: 'text', text: 'list the files' }],
        at: null,
        echo: 'confirmed',
        subagent: null,
      },
      {
        kind: 'text',
        id: 'lxd1-m2',
        markdown: 'Here they are. More text.',
        streaming: false,
        subagent: null,
      },
    ])
    expect(driver.replayed()).toEqual(driver.view)
  })

  test('incremental _ai.localix/after resume appends missed updates atomically onto existing items', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.line(REPLAYED_USER)
    driver.line(REPLAY_COMPLETE)
    driver.answer('session/resume', RESUME_RESULT)
    expect(driver.view.open[SID]?.items).toHaveLength(1)

    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    driver.event({ kind: 'due' })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    expect(driver.last('session/resume')?.params?.['replayFrom']).toEqual({
      type: '_ai.localix/after',
      cursor: 'Kq3vX9mT2bLw:9',
      tail: { turns: 6, bytes: 384 * 1024 },
    })

    driver.line(RUNNING)
    expect(opsOf(driver.line(ANSWER_CHUNK))).toEqual([])
    expect(driver.view.open[SID]?.items).toHaveLength(1)

    const incrementalComplete = update(
      { sessionUpdate: 'replay_complete' },
      { 'ai.localix/cursor': 'Kq3vX9mT2bLw:10' },
    )
    const commitOps = opsOf(driver.line(incrementalComplete))
    expect(commitOps).toHaveLength(1)
    expect(commitOps[0]?.op).toBe('session.open')
    const session = driver.view.open[SID]
    expect(session?.open).toBe('live')
    expect(session?.history).toBe('more')
    expect(plain(session?.items.map((item) => item.id))).toEqual(['lxd1-m3', 'lxd1-m2'])
    expect(driver.replayed()).toEqual(driver.view)
  })
})

describe('replay edge cases', () => {
  test('onResumed flushes buffered updates if the daemon answers without replay_complete', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.line(REPLAYED_USER)
    driver.line(ANSWER_CHUNK)
    expect(driver.view.open[SID]?.items).toEqual([])

    driver.answer('session/resume', RESUME_RESULT)
    const session = driver.view.open[SID]
    expect(session?.open).toBe('live')
    expect(plain(session?.items.map((item) => item.id))).toEqual(['lxd1-m3', 'lxd1-m2'])
    const answer = session?.items[1]
    expect(answer && 'streaming' in answer ? answer.streaming : null).toBe(false)
    expect(driver.replayed()).toEqual(driver.view)
  })

  test('onResumeFailed drops buffered updates cleanly', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.line(REPLAYED_USER)
    expect(driver.state.live[SID]?.replayBuffer).toHaveLength(1)

    driver.fail('session/resume', -32603, 'Temporary error')
    expect(driver.state.live[SID]?.replayBuffer).toEqual([])
    expect(driver.view.open[SID]?.open).toBe('live')
    expect(driver.view.open[SID]?.items.some((item) => item.id === 'lxd1-m3')).toBe(false)
  })

  test('disconnecting mid-replay clears buffered updates before the next resume', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.line(REPLAYED_USER)
    expect(driver.state.live[SID]?.replayBuffer).toHaveLength(1)

    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    expect(driver.state.live[SID]?.replayBuffer).toEqual([])
    driver.event({ kind: 'due' })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    driver.line(ANSWER_CHUNK)
    driver.line(REPLAY_COMPLETE)
    expect(plain(driver.view.open[SID]?.items.map((item) => item.id))).toEqual(['lxd1-m2'])
  })

  test('a non-behind gap buffers the full replacement history until replay_complete', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.line(REPLAYED_USER)
    driver.line(REPLAY_COMPLETE)
    driver.answer('session/resume', RESUME_RESULT)

    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/session/gap',
      params: { sessionId: SID, reason: 'restart' },
    })
    expect(driver.view.open[SID]?.open).toBe('replaying')
    expect(opsOf(driver.line(ANSWER_CHUNK))).toEqual([])
    // Previous items stay steady in the view until replay_complete atomically swaps the replacement.
    expect(driver.view.open[SID]?.items).toHaveLength(1)
    const commitOps = opsOf(driver.line(REPLAY_COMPLETE))
    expect(commitOps).toHaveLength(1)
    expect(commitOps[0]?.op).toBe('session.open')
    expect(plain(driver.view.open[SID]?.items.map((item) => item.id))).toEqual(['lxd1-m2'])
  })
})
