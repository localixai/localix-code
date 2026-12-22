/**
 * History comes light and is read as it is needed: a call's heavy parts stay with the daemon
 * until the call is opened, an answer cut between two pages is one again, a history the daemon
 * keeps elsewhere is found anew, and one it keeps no more says so.
 */
import { describe, expect, test } from 'bun:test'

import type { ToolItem } from '@localix-code/contracts'
import { itemId } from '@localix-code/contracts'

import { Driver, must, SID } from './support/driver.ts'
import { IDLE, pageResult, REPLAYED_USER, S, update } from './support/fixtures.ts'

const HISTORY = '_ai.localix/session/history'
const STEP = '_ai.localix/session/step'
const TOOL = must(itemId('call-1'))
const LEFT = { _meta: { 'ai.localix/left': 9000 } }

const shot = (data: string) => ({
  type: 'content',
  content: { type: 'image', mimeType: 'image/png', data },
})
const call = (fields: object) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: 'call-1',
  title: 'Read shot.png',
  status: 'completed',
  ...fields,
})
const chunk = (messageId: string, text: string) => ({
  sessionUpdate: 'agent_message_chunk',
  messageId,
  content: { type: 'text', text },
})
const note = (body: object) => ({ params: { sessionId: S, update: body } })

function opened(updates: Parameters<typeof pageResult>[0]): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', pageResult(updates))
  return driver
}

/** A chat whose one call has its picture with the daemon. */
const light = () => opened([REPLAYED_USER, note(call({ content: [shot('')], ...LEFT })), IDLE()])
const tool = (driver: Driver): ToolItem | undefined =>
  driver.view.open[SID]?.items.find((item): item is ToolItem => item.id === TOOL && 'tool' in item)
const texts = (driver: Driver): string[] =>
  (driver.view.open[SID]?.items ?? []).flatMap((item) =>
    'markdown' in item ? [item.markdown] : [],
  )
const older = (driver: Driver) => driver.intent({ type: 'history.older', session: SID })
const whole = (driver: Driver) => driver.intent({ type: 'tool.whole', session: SID, tool: TOOL })

describe('a call with parts left with the daemon', () => {
  test('is read whole once as it is opened, its place and state kept', () => {
    const driver = light()
    expect(tool(driver)?.rest).toBe('away')
    whole(driver)
    whole(driver)
    expect(driver.count(STEP)).toBe(1)
    expect(driver.last(STEP)?.params).toEqual({ sessionId: SID, toolCallId: 'call-1' })
    expect(tool(driver)?.rest).toBe('loading')
    driver.answer(STEP, { updates: [call({ content: [shot('QUJD')] })] })
    expect(tool(driver)).toMatchObject({
      rest: 'here',
      status: 'completed',
      body: [{ kind: 'image', data: 'QUJD' }],
    })
    whole(driver)
    expect(driver.count(STEP)).toBe(1)
  })

  test('says what the daemon keeps no more, and asks again for what only did not come', () => {
    const driver = light()
    whole(driver)
    driver.fail(STEP, -32603, 'busy')
    expect(tool(driver)?.rest).toBe('failed')
    whole(driver)
    driver.answer(STEP, { updates: [call({ content: [shot('')], ...LEFT })] })
    expect(tool(driver)?.rest).toBe('gone')
  })

  test("a terminal's output left there marks the call that shows it, heard of before or after", () => {
    const terminal = { sessionUpdate: 'terminal_update', terminalId: 't1', command: 'ls', ...LEFT }
    const shows = call({ content: [{ type: 'terminal', terminalId: 't1' }] })
    expect(tool(opened([note(terminal), note(shows)]))?.rest).toBe('away')
    expect(tool(opened([note(shows), note(terminal)]))?.rest).toBe('away')
    expect(tool(opened([note(shows)]))?.rest).toBe('here')
  })
})

describe('older pages', () => {
  test('are asked for light', () => {
    const driver = opened([REPLAYED_USER, IDLE()])
    expect(driver.last('session/resume')?.params?.['replayFrom']).toMatchObject({ light: true })
    older(driver)
    expect(driver.last(HISTORY)?.params).toMatchObject({ light: true })
  })

  test('an answer and a call cut between two pages are one again', () => {
    const driver = opened([
      note(chunk('a1', 'world')),
      note({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed' }),
    ])
    older(driver)
    const begun = call({ status: 'in_progress', kind: 'read', rawInput: { path: '/w/a' } })
    driver.answer(HISTORY, { complete: true, updates: [chunk('a1', 'hello '), begun] })
    expect(texts(driver)).toEqual(['hello world'])
    expect(tool(driver)).toMatchObject({
      title: 'Read shot.png',
      tool: 'read',
      status: 'completed',
    })
    expect(tool(driver)?.input).toContain('/w/a')
  })

  test('a mark into a history kept elsewhere opens the chat anew, once', () => {
    const driver = opened([REPLAYED_USER, IDLE()])
    const opens = driver.count('session/resume')
    older(driver)
    driver.answer(HISTORY, { complete: false, expired: true, updates: [] })
    expect(driver.count('session/resume')).toBe(opens + 1)
    const from = driver.last('session/resume')?.params?.['replayFrom']
    expect(from).not.toHaveProperty('after')
    driver.answer('session/resume', pageResult([REPLAYED_USER, IDLE()]))
    expect(driver.view.open[SID]?.history).toBe('more')
    older(driver)
    driver.answer(HISTORY, { complete: false, expired: true, updates: [] })
    expect(driver.count('session/resume')).toBe(opens + 1)
    expect(driver.view.open[SID]?.history).toBe('cut')
  })

  test('the end of what is kept is told from the beginning of the chat', () => {
    const driver = opened([REPLAYED_USER, IDLE()])
    older(driver)
    driver.answer(HISTORY, { complete: false, updates: [chunk('a0', 'long ago')] })
    expect(driver.view.open[SID]?.history).toBe('cut')
    // A live update after it changes nothing of that.
    driver.line(update({ sessionUpdate: 'state_update', state: 'running' }))
    expect(driver.view.open[SID]?.history).toBe('cut')
  })
})
