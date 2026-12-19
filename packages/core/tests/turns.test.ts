/**
 * Opening a session and its turns, scripted from the protocol page: a cold open from the tail,
 * older history, a prompt shown at once and confirmed by its echo, prompts queued behind a
 * running turn and sent in order, a cancel that keeps the queue, and S22: closing a page never
 * cancels a turn or closes a session.
 */
import { describe, expect, test } from 'bun:test'

import { promptKey } from '@localix-code/contracts'

import { Driver, must, plain, SID, VIEW } from './support/driver.ts'
import {
  ANSWER_CHUNK,
  ECHO,
  HISTORY_RESULT,
  IDLE,
  initResult,
  REPLAY_COMPLETE,
  REPLAYED_USER,
  RESUME_RESULT,
  RUNNING,
  update,
} from './support/fixtures.ts'

const KEY = must(promptKey('5d0e9a43-1c7b-4f6e-8a21-9b3c2d4e5f60'))
const text = (value: string) => [{ kind: 'text' as const, text: value }]

function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.line(REPLAYED_USER)
  driver.line(REPLAY_COMPLETE)
  driver.answer('session/resume', RESUME_RESULT)
  return driver
}

describe('opening', () => {
  test('a cold open resumes from the lean initial tail and goes opening → replaying → live', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    expect(driver.last('session/resume')?.params).toEqual({
      sessionId: SID,
      cwd: '/home/ana/shop',
      mcpServers: [],
      replayFrom: { type: '_ai.localix/tail', turns: 6, bytes: 384 * 1024 },
    })
    expect(driver.view.open[SID]?.open).toBe('opening')
    driver.line(REPLAYED_USER)
    expect(driver.view.open[SID]?.open).toBe('replaying')
    driver.line(REPLAY_COMPLETE)
    driver.answer('session/resume', RESUME_RESULT)
    const session = driver.view.open[SID]
    expect(session?.open).toBe('live')
    expect(session?.history).toBe('more')
    expect(plain(session?.items)).toEqual([
      {
        kind: 'user',
        id: 'lxd1-m3',
        parts: text('list the files'),
        at: null,
        echo: 'confirmed',
        subagent: null,
      },
    ])
    expect(session?.options.map((option) => option.id)).toEqual(['model'])
    expect(plain(session?.harness)).toEqual({ id: 'claude-acp', name: 'Claude Code' })
  })

  test('older history is read before the mark and put first', () => {
    const driver = opened()
    driver.intent({ type: 'history.older', session: SID })
    expect(driver.view.open[SID]?.history).toBe('loading')
    const older = { sessionId: SID, before: 'Kq3vX9mT2bLw.1.0', turns: 12, bytes: 512 * 1024 }
    expect(driver.last('_ai.localix/session/history')?.params).toEqual(older)
    driver.answer('_ai.localix/session/history', HISTORY_RESULT)
    const session = driver.view.open[SID]
    expect(plain(session?.items.map((item) => item.id))).toEqual(['lxd1-m1', 'lxd1-m3'])
    expect(session?.history).toBe('complete')
  })

  test('a session the daemon no longer has becomes a notice, logged', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.fail('session/resume', -32002, 'Resource not found')
    const last = driver.view.open[SID]?.items.at(-1)
    expect(last).toMatchObject({ kind: 'notice', level: 'error' })
    const said = last && 'text' in last ? last.text : ''
    expect(said).toMatch(/not found.*Start a new chat/)
    expect(driver.of('log').some((e) => 'text' in e && e.text.includes('-32002'))).toBe(true)
  })

  test('a chat its agent cannot open again says so in plain words', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.fail('session/resume', -32601, 'session/resume is not offered')
    const last = driver.view.open[SID]?.items.at(-1)
    expect(last).toMatchObject({ kind: 'notice', level: 'error' })
    const said = last && 'text' in last ? last.text : ''
    expect(said).toContain('cannot open this chat again')
    expect(said).not.toContain('not offered')
  })
})

describe('a turn', () => {
  test('a prompt shows at once, is sent with its key, and its echo confirms it', () => {
    const driver = opened()
    driver.intent({ type: 'prompt', session: SID, key: KEY, parts: text('list the files') })
    expect(driver.view.open[SID]?.items.at(-1)).toMatchObject({ id: KEY, echo: 'sent' })
    expect(driver.last('session/prompt')?.params).toEqual({
      sessionId: SID,
      prompt: [{ type: 'text', text: 'list the files' }],
      idempotencyKey: KEY,
    })
    driver.line(ECHO(KEY))
    driver.answer('session/prompt', { messageId: 'lxd1-u1' })
    driver.line(RUNNING)
    driver.line(ANSWER_CHUNK)
    driver.line(IDLE())
    const session = driver.view.open[SID]
    expect(plain(session?.items.slice(-2))).toEqual([
      {
        kind: 'user',
        id: KEY,
        parts: text('list the files'),
        at: 1795953600000,
        echo: 'confirmed',
        subagent: null,
      },
      {
        kind: 'text',
        id: 'lxd1-m2',
        markdown: 'Here they are.',
        streaming: false,
        subagent: null,
      },
    ])
    expect(session?.turn).toEqual({ state: 'idle', since: 1795953602400, stopReason: 'end_turn' })
  })

  test('prompts sent while a turn runs wait and go in order, one per turn', () => {
    const driver = opened()
    const keys = ['k1', 'k2', 'k3'].map((raw) => must(promptKey(raw)))
    for (const key of keys) driver.intent({ type: 'prompt', session: SID, key, parts: text(key) })
    expect(driver.count('session/prompt')).toBe(1)
    expect(plain(driver.view.open[SID]?.queue.map((queued) => queued.key))).toEqual(['k2', 'k3'])
    driver.line(RUNNING)
    driver.line(IDLE())
    expect(driver.count('session/prompt')).toBe(2)
    expect(driver.last('session/prompt')?.params?.['idempotencyKey']).toBe('k2')
    driver.intent({ type: 'queue.remove', session: SID, key: must(keys[2]) })
    driver.line(RUNNING)
    driver.line(IDLE())
    expect(driver.count('session/prompt')).toBe(2)
    expect(driver.view.open[SID]?.queue).toEqual([])
  })
})

describe('cancel and close', () => {
  test('a cancel is session/cancel, and the queue waits after the cancelled turn', () => {
    const driver = opened()
    driver.intent({ type: 'prompt', session: SID, key: must(promptKey('a')), parts: text('a') })
    driver.intent({ type: 'prompt', session: SID, key: must(promptKey('b')), parts: text('b') })
    driver.line(RUNNING)
    driver.intent({ type: 'cancel', session: SID })
    expect(driver.last('session/cancel')).toEqual({
      jsonrpc: '2.0',
      method: 'session/cancel',
      params: { sessionId: SID },
    })
    driver.line(IDLE('cancelled'))
    expect(driver.count('session/prompt')).toBe(1)
    expect(plain(driver.view.open[SID]?.queue.map((queued) => queued.key))).toEqual(['b'])
  })

  test('S22: closing every page sends nothing: no cancel, no close', () => {
    const driver = opened()
    driver.intent({ type: 'prompt', session: SID, key: KEY, parts: text('go') })
    driver.line(RUNNING)
    const before = driver.sent().length
    const effects = driver.event({ kind: 'view.closed', view: VIEW, returns: true })
    expect(driver.sent().length).toBe(before)
    expect(effects.some((effect) => effect.kind === 'kill')).toBe(false)
    expect(driver.view.open[SID]?.turn.state).toBe('running')
  })

  test('a persisted session comes back as opening and is resumed from its tail', () => {
    const driver = new Driver({
      routes: { [VIEW]: { kind: 'session', session: SID } },
      open: [{ id: SID, cwd: '/w', cursor: 'c:1' }],
    })
    expect(driver.view.open[SID]?.open).toBe('opening')
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    expect(driver.last('session/resume')?.params?.['cwd']).toBe('/w')
    driver.event({ kind: 'view.opened', view: VIEW, route: null })
    const route = driver.effects.findLast(
      (effect) => 'message' in effect && 'route' in effect.message,
    )
    expect(route && 'message' in route ? route.message : null).toEqual({
      type: 'route',
      route: { kind: 'session', session: SID },
    })
  })
})

const state = (value: string, at: number) =>
  update({ sessionUpdate: 'state_update', state: value }, { 'ai.localix/at': at })

describe('a turn under way', () => {
  test('going between running and waiting keeps when the turn started; its end is its own', () => {
    const driver = opened()
    driver.line(state('running', 1000))
    driver.line(state('requires_action', 4000))
    driver.line(state('running', 5000))
    expect(driver.view.open[SID]?.turn).toMatchObject({ state: 'running', since: 1000 })
    driver.line(state('idle', 9000))
    expect(driver.view.open[SID]?.turn).toMatchObject({ state: 'idle', since: 9000 })
  })
})

describe('a failed reply', () => {
  test("the agent's refusal of a prompt is a notice that holds the prompt's parts for Retry", () => {
    const driver = opened()
    driver.intent({ type: 'prompt', session: SID, key: KEY, parts: text('list the files') })
    driver.fail('session/prompt', -32603, 'The agent stopped')
    const last = driver.view.open[SID]?.items.at(-1)
    expect(last).toMatchObject({ kind: 'notice', level: 'error', retry: text('list the files') })
    expect(driver.of('refused')).toEqual([
      { kind: 'refused', method: 'session/prompt', code: -32603 },
    ])
  })

  test('a chat its agent cannot open again says so and offers no Retry', () => {
    // The agent's process ended and the one started in its place does not reopen chats: the
    // daemon's call to reopen it is answered "not offered", and sending again would only fail.
    const driver = opened()
    driver.intent({ type: 'prompt', session: SID, key: KEY, parts: text('list the files') })
    driver.fail('session/prompt', -32601, 'session/resume is not offered')
    const last = driver.view.open[SID]?.items.at(-1)
    expect(last).toMatchObject({ kind: 'notice', level: 'error', retry: null })
    expect(last && 'text' in last ? last.text : '').toBe(
      'The agent cannot open this chat again: it does not reopen chats after it restarts. Start a new chat to go on.',
    )
  })

  test('Retry sends that message again under a new key, once', () => {
    const driver = opened()
    driver.intent({ type: 'prompt', session: SID, key: KEY, parts: text('list the files') })
    driver.fail('session/prompt', -32603, 'The agent stopped')
    const again = must(promptKey('7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'))
    driver.intent({ type: 'prompt.retry', session: SID, key: again })
    expect(driver.count('session/prompt')).toBe(2)
    expect(driver.last('session/prompt')?.params).toMatchObject({ idempotencyKey: again })
    driver.intent({ type: 'prompt.retry', session: SID, key: KEY })
    expect(driver.count('session/prompt')).toBe(2)
  })

  test("a turn the agent could not finish says why, in the agent's own words", () => {
    // The daemon ends a failed turn as idle with stopReason `error` and the agent's message: an
    // agent not signed in, a model it cannot reach. The person reads the reason, not a bare code.
    const driver = opened()
    driver.line(state('running', 1000))
    driver.line(
      update({
        sessionUpdate: 'state_update',
        state: 'idle',
        stopReason: 'error',
        error: { code: -32603, message: 'Invalid API key · Please run /login' },
      }),
    )
    const last = driver.view.open[SID]?.items.at(-1)
    expect(last).toMatchObject({ kind: 'notice', level: 'error' })
    expect(last && 'text' in last ? last.text : '').toBe(
      'The agent could not finish: Invalid API key · Please run /login',
    )
  })

  test('a notice no prompt failed for offers no Retry', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.fail('session/resume', -32002, 'Resource not found')
    expect(driver.view.open[SID]?.items.at(-1)).toMatchObject({ kind: 'notice', retry: null })
  })
})

// ACP's -32000 is "authentication required": an agent just added and not signed in yet. That is
// news of the agent, not a failure of the chat: it reads as signed out, and the composer offers
// its sign-in from that state.
const harnessList = {
  jsonrpc: '2.0',
  method: '_ai.localix/harnesses/changed',
  params: {
    changed: [],
    harnesses: [{ id: 'claude-acp', name: 'Claude Code', state: 'ready', authMethods: [] }],
  },
}
const authFailed = update({
  sessionUpdate: 'state_update',
  state: 'idle',
  stopReason: 'error',
  error: { code: -32000, message: 'Authentication required' },
})

describe('signing in', () => {
  test('a turn that needs the agent signed in marks it signed out and adds no error', () => {
    const driver = opened()
    driver.line(harnessList)
    const before = driver.view.open[SID]?.items.length
    driver.line(state('running', 1000))
    driver.line(authFailed)
    expect(driver.view.open[SID]?.items.length).toBe(before)
    const harness = driver.view.open[SID]?.harness?.id
    expect(harness).toBeDefined()
    expect(driver.view.agents.signedIn[harness ?? ('' as never)]).toBe('unauthenticated')
  })

  test('a prompt refused for want of sign-in is the same news', () => {
    const driver = opened()
    driver.intent({ type: 'prompt', session: SID, key: KEY, parts: text('list the files') })
    driver.fail('session/prompt', -32000, 'Authentication required')
    const last = driver.view.open[SID]?.items.at(-1)
    expect(last && 'level' in last).toBe(false)
    const harness = driver.view.open[SID]?.harness?.id ?? ('' as never)
    expect(driver.view.agents.signedIn[harness]).toBe('unauthenticated')
  })

  test('any other failure is a notice, and says nothing of the sign-in', () => {
    const driver = opened()
    driver.intent({ type: 'prompt', session: SID, key: KEY, parts: text('list the files') })
    driver.fail('session/prompt', -32603, 'The agent stopped')
    expect(driver.view.open[SID]?.items.at(-1)).toMatchObject({ kind: 'notice', level: 'error' })
    expect(Object.values(driver.view.agents.signedIn)).not.toContain('unauthenticated')
  })
})
