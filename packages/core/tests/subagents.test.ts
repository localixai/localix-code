/**
 * Subagents and background work: a launch and the updates its subagent made fold into one
 * subagent with its own items (its text apart from the agent's), a nested one names its parent,
 * its phase follows its launching call and the questions on it; background work is replaced by
 * each list, kept when the turn ends, ended by a terminal's exit; stopping is one request each.
 */
import { describe, expect, test } from 'bun:test'

import { itemId } from '@localix-code/contracts'

import { Driver, must, plain, SID } from './support/driver.ts'
import { IDLE, PERMISSION, REPLAY_COMPLETE, RESUME_RESULT, update } from './support/fixtures.ts'

function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.line(REPLAY_COMPLETE)
  driver.answer('session/resume', RESUME_RESULT)
  return driver
}

const by = (mark: Record<string, unknown>) => ({ _meta: { 'ai.localix/subagent': mark } })

function launch(driver: Driver, id: string, extra: Record<string, unknown> = {}): void {
  driver.line(
    update({
      sessionUpdate: 'tool_call_update',
      toolCallId: id,
      title: `Run ${id}`,
      status: 'in_progress',
      ...by({ launch: { name: 'explore' }, ...extra }),
    }),
  )
}

function call(driver: Driver, id: string, status: string): void {
  driver.line(
    update({ sessionUpdate: 'tool_call_update', toolCallId: id, status }, { 'ai.localix/at': 9 }),
  )
}

const subagents = (driver: Driver) =>
  plain(driver.view.open[SID]?.subagents) as Record<string, unknown>[]
const itemOf = (driver: Driver, id: string) =>
  driver.view.open[SID]?.items.find((item) => item.id === must(itemId(id)))

describe('subagents', () => {
  test('a launch and its updates fold into one subagent with its own items', () => {
    const driver = opened()
    launch(driver, 'task-1')
    driver.line(
      update({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'c-1',
        title: 'Read a.ts',
        status: 'completed',
        ...by({ parent: 'task-1' }),
      }),
    )
    driver.line(
      update({
        sessionUpdate: 'agent_message_chunk',
        messageId: 'm1',
        content: { type: 'text', text: 'found it' },
        ...by({ parent: 'task-1' }),
      }),
    )
    driver.line(
      update({
        sessionUpdate: 'agent_message_chunk',
        messageId: 'm1',
        content: { type: 'text', text: 'main' },
      }),
    )
    expect(subagents(driver)).toMatchObject([
      {
        id: 'task-1',
        name: 'explore',
        title: 'Run task-1',
        phase: 'running',
        background: false,
        parent: null,
        report: null,
        endedAt: null,
      },
    ])
    expect(itemOf(driver, 'c-1')).toMatchObject({ subagent: 'task-1' })
    expect(itemOf(driver, 'task-1/m1')).toMatchObject({ subagent: 'task-1', markdown: 'found it' })
    expect(itemOf(driver, 'm1')).toMatchObject({ subagent: null, markdown: 'main' })
    driver.line(
      update({
        sessionUpdate: 'agent_message',
        messageId: 'm2',
        content: [{ type: 'text', text: 'All done' }],
        ...by({ parent: 'task-1', report: 'All done' }),
      }),
    )
    call(driver, 'task-1', 'completed')
    expect(subagents(driver)[0]).toMatchObject({ phase: 'done', report: 'All done' })
    expect(subagents(driver)[0]?.['endedAt']).toBe(9)
  })
})

describe('nested subagents and their phase', () => {
  test('a subagent launched by a subagent names it as its parent', () => {
    const driver = opened()
    launch(driver, 'task-1', { background: true })
    driver.line(
      update({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'task-2',
        title: 'Grep',
        status: 'in_progress',
        ...by({ parent: 'task-1', launch: { name: 'grep' } }),
      }),
    )
    expect(
      subagents(driver).map((entry) => [entry['id'], entry['parent'], entry['background']]),
    ).toEqual([
      ['task-1', null, true],
      ['task-2', 'task-1', false],
    ])
    expect(itemOf(driver, 'task-2')).toMatchObject({ subagent: 'task-1' })
  })

  test('the phase follows the launching call and the questions on it', () => {
    const driver = opened()
    launch(driver, 'call-1')
    driver.line(PERMISSION)
    expect(subagents(driver)[0]?.['phase']).toBe('waiting')
    launch(driver, 'task-f')
    call(driver, 'task-f', 'failed')
    launch(driver, 'task-s')
    call(driver, 'task-s', 'cancelled')
    expect(subagents(driver).map((entry) => entry['phase'])).toEqual([
      'waiting',
      'failed',
      'stopped',
    ])
  })

  test('stopping a subagent cancels its launching call', () => {
    const driver = opened()
    launch(driver, 'task-1')
    driver.intent({ type: 'tool.cancel', session: SID, tool: must(itemId('task-1')) })
    expect(driver.last('tool_call/cancel')?.params).toEqual({
      sessionId: SID,
      toolCallId: 'task-1',
    })
  })
})

function background(driver: Driver, work: readonly object[], state = 'running'): void {
  driver.line(update({ sessionUpdate: 'state_update', state, background: work }))
}

const TERMINAL = { type: 'terminal', terminalId: 't1' }
const CALL = { type: 'tool_call', toolCallId: 'call-9' }

/** A dev server in the background: a call showing terminal t1, both stoppable. */
function devServer(driver: Driver): void {
  driver.line(
    update({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-9',
      title: 'Start the server',
      status: 'in_progress',
      capabilities: { cancel: {} },
      content: [{ type: 'terminal', terminalId: 't1' }],
    }),
  )
  driver.line(
    update({
      sessionUpdate: 'terminal_update',
      terminalId: 't1',
      command: 'npm run dev',
      output: { data: '\u001b[32mready\u001b[0m on :5173\n\n' },
      capabilities: { cancel: {} },
    }),
  )
}

describe('background work', () => {
  test('each list replaces the last, an idle turn keeps it, an exit ends a terminal', () => {
    const driver = opened()
    devServer(driver)
    background(driver, [TERMINAL])
    expect(plain(driver.view.open[SID]?.background)).toEqual([
      {
        kind: 'terminal',
        id: 't1',
        tool: 'call-9',
        title: 'npm run dev',
        lastLine: 'ready on :5173',
        stoppable: true,
        startedAt: null,
      },
    ])
    driver.line(IDLE())
    expect(driver.view.open[SID]?.background.length).toBe(1)
    background(driver, [CALL])
    expect(plain(driver.view.open[SID]?.background)).toMatchObject([
      { kind: 'tool', id: 'call-9', title: 'Start the server', stoppable: true },
    ])
    background(driver, [TERMINAL, CALL])
    driver.line(
      update({ sessionUpdate: 'terminal_update', terminalId: 't1', exitStatus: { exitCode: 0 } }),
    )
    expect(driver.view.open[SID]?.background.map((work) => work.kind)).toEqual(['tool'])
    const status = driver.of('status').at(-1)
    expect(status && 'status' in status ? status.status.background : -1).toBe(1)
  })

  test('a terminal is stopped alone with terminal/cancel; a refusal becomes a notice', () => {
    const driver = opened()
    driver.intent({ type: 'terminal.cancel', session: SID, terminal: 't1' })
    expect(driver.last('terminal/cancel')?.params).toEqual({ sessionId: SID, terminalId: 't1' })
    driver.fail('terminal/cancel', -32602, 'Invalid params')
    expect(driver.view.open[SID]?.items.at(-1)).toMatchObject({ kind: 'notice', level: 'error' })
  })
})
