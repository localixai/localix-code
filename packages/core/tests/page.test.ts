/**
 * A chat opens with its history in the `session/resume` answer (`ai.localix/page`, TERM-161):
 * nothing is shown before the answer, the page is folded in one pass and shown in one
 * `session.open`, live; what came after the cursor this core folded is added to what the chat
 * holds; a page that starts again takes the place of what it held, but for the questions open on
 * this connection; the live updates after the answer fold as they come.
 */
import { describe, expect, test } from 'bun:test'

import type { ViewOp } from '@localix-code/contracts'

import { Driver, plain, SID } from './support/driver.ts'
import {
  ANSWER_CHUNK,
  IDLE,
  initResult,
  PAGE_RESULT,
  pageResult,
  PERMISSION,
  REPLAYED_USER,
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

/** The daemon's process ended and a new one greeted this core again. */
function restarted(driver: Driver): void {
  driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
  driver.event({ kind: 'due' })
  driver.event({ kind: 'spawned' })
  driver.answer('initialize', initResult())
}

/** The stream skipped updates for this client. */
const GAP = {
  jsonrpc: '2.0',
  method: '_ai.localix/session/gap',
  params: { sessionId: SID, reason: 'behind' },
}

const ids = (driver: Driver) => plain(driver.view.open[SID]?.items.map((item) => item.id))

describe('a chat opened with its page', () => {
  test('asks for the newest turns and shows them whole, live, in one session.open', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    expect(driver.last('session/resume')?.params?.['replayFrom']).toEqual({
      type: '_ai.localix/page',
      turns: 6,
      bytes: 384 * 1024,
      light: true,
    })
    expect(driver.view.open[SID]?.open).toBe('opening')
    const page = pageResult([REPLAYED_USER, RUNNING, ANSWER_CHUNK, IDLE()])
    const ops = opsOf(driver.answer('session/resume', page)).filter(
      (op) => op.op !== 'session.meta',
    )
    expect(ops.map((op) => op.op)).toEqual(['session.open'])
    const session = driver.view.open[SID]
    expect(session?.open).toBe('live')
    expect(session?.history).toBe('more')
    expect(session?.turn.state).toBe('idle')
    expect(plain(session?.items)).toEqual([
      {
        kind: 'user',
        id: 'lxd1-m3',
        parts: [{ kind: 'text', text: 'list the files' }],
        at: null,
        echo: 'confirmed',
        subagent: null,
      },
      { kind: 'text', id: 'lxd1-m2', markdown: 'Here they are.', streaming: false, subagent: null },
    ])
    expect(session?.options.map((option) => option.id)).toEqual(['model'])
    expect(driver.state.live[SID]?.cursor).toBe('Kq3vX9mT2bLw:9')
    expect(driver.replayed()).toEqual(driver.view)
  })

  test('a page mid-turn shows the turn running, and what follows folds as it comes', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.answer('session/resume', pageResult([REPLAYED_USER, RUNNING], { older: null }))
    expect(driver.view.open[SID]?.turn.state).toBe('running')
    expect(driver.view.open[SID]?.history).toBe('complete')
    driver.line(ANSWER_CHUNK)
    driver.line(IDLE())
    expect(ids(driver)).toEqual(['lxd1-m3', 'lxd1-m2'])
    expect(driver.view.open[SID]?.turn.state).toBe('idle')
    expect(driver.state.live[SID]?.cursor).toBe('Kq3vX9mT2bLw:9')
  })
})

test('an agent saying idle again after the page does not move when its turn ended', () => {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  // A history the agent replayed carries no times: when its turn ended is unknown.
  const replayed = update({ sessionUpdate: 'state_update', state: 'idle' })
  driver.answer('session/resume', pageResult([REPLAYED_USER, replayed]))
  expect(driver.view.open[SID]?.turn.since).toBeNull()
  driver.line(IDLE())
  expect(driver.view.open[SID]?.turn).toMatchObject({ state: 'idle', since: null })
  // A turn that runs and ends is timed as it ends.
  driver.line(RUNNING)
  driver.line(IDLE())
  expect(driver.view.open[SID]?.turn.since).toBe(1795953602400)
})

test('a page that never says its turn state holds an ended turn, and a later idle is no new end', () => {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', pageResult([REPLAYED_USER, ANSWER_CHUNK]))
  expect(driver.view.open[SID]?.turn).toMatchObject({ state: 'idle', since: null })
  driver.line(IDLE())
  expect(driver.view.open[SID]?.turn.since).toBeNull()
})

describe('a chat opened again', () => {
  test('back after a restart, it asks for what came after its cursor and adds it', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.answer('session/resume', PAGE_RESULT)
    restarted(driver)
    expect(driver.view.open[SID]?.open).toBe('opening')
    expect(ids(driver)).toEqual(['lxd1-m3'])
    expect(driver.last('session/resume')?.params?.['replayFrom']).toEqual({
      type: '_ai.localix/page',
      turns: 6,
      bytes: 384 * 1024,
      light: true,
      after: 'Kq3vX9mT2bLw:9',
    })
    const since = pageResult([RUNNING, ANSWER_CHUNK], { from: 'after', cursor: 'Kq3vX9mT2bLw:12' })
    driver.answer('session/resume', since)
    expect(driver.view.open[SID]?.open).toBe('live')
    expect(driver.view.open[SID]?.history).toBe('more')
    expect(ids(driver)).toEqual(['lxd1-m3', 'lxd1-m2'])
    expect(driver.state.live[SID]?.cursor).toBe('Kq3vX9mT2bLw:12')
    expect(driver.replayed()).toEqual(driver.view)
  })

  test('a newest page after a restart takes the place of what the chat held', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.answer('session/resume', PAGE_RESULT)
    restarted(driver)
    driver.answer('session/resume', pageResult([ANSWER_CHUNK], { cursor: 'Ab12Cd34Ef56:3' }))
    expect(ids(driver)).toEqual(['lxd1-m2'])
    expect(driver.state.live[SID]?.cursor).toBe('Ab12Cd34Ef56:3')
  })

  test('a gap asks for the chat again, and its page takes the place of what was skipped', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.answer('session/resume', PAGE_RESULT)
    const before = driver.count('session/resume')
    driver.line(GAP)
    expect(driver.count('session/resume')).toBe(before + 1)
    expect(ids(driver)).toEqual(['lxd1-m3'])
    driver.answer('session/resume', pageResult([REPLAYED_USER, ANSWER_CHUNK]))
    expect(ids(driver)).toEqual(['lxd1-m3', 'lxd1-m2'])
  })

  test('a question open as the chat is asked for again stays: the daemon puts it once', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.answer('session/resume', PAGE_RESULT)
    driver.line(PERMISSION)
    driver.line(GAP)
    driver.answer('session/resume', pageResult([REPLAYED_USER, RUNNING]))
    expect(driver.view.open[SID]?.asks).toHaveLength(1)
    expect(driver.view.open[SID]?.turn.state).toBe('waiting')
  })

  test('a refused open is live with what it held and says why', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.fail('session/resume', -32603, 'Temporary error')
    expect(driver.view.open[SID]?.open).toBe('live')
    expect(driver.view.open[SID]?.items.at(-1)).toMatchObject({ kind: 'notice' })
    expect(driver.state.live[SID]?.resumed).toBe(false)
  })

  test('an update before the answer is folded as it comes, and the page then takes its place', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.line(
      update({
        sessionUpdate: 'agent_message_chunk',
        messageId: 'x',
        content: { type: 'text', text: 'stray' },
      }),
    )
    driver.answer('session/resume', PAGE_RESULT)
    expect(ids(driver)).toEqual(['lxd1-m3'])
  })
})
