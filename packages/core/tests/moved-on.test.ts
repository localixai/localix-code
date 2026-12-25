/**
 * What the agent says is done streaming once it moves on: a tool call it begins, another message
 * or a thought ends the text before it, so only what is still being written shows the caret. A
 * subagent moving on ends only its own text, and a later update of a tool already begun ends
 * nothing.
 */
import { describe, expect, test } from 'bun:test'

import { Driver, SID } from './support/driver.ts'
import { pageResult, update } from './support/fixtures.ts'

function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', pageResult([]))
  return driver
}

const SUB = { 'ai.localix/subagent': { parent: 'call-9' } }

const said = (id: string, text: string, meta?: object) =>
  update({
    sessionUpdate: 'agent_message_chunk',
    messageId: id,
    content: { type: 'text', text },
    ...(meta ? { _meta: meta } : {}),
  })

const thought = (id: string, text: string) =>
  update({ sessionUpdate: 'agent_thought_chunk', messageId: id, content: { type: 'text', text } })

const tool = (id: string, status: string, meta?: object) =>
  update({
    sessionUpdate: 'tool_call_update',
    toolCallId: id,
    title: 'Run',
    status,
    ...(meta ? { _meta: meta } : {}),
  })

function streamingOf(driver: Driver, kind: 'text' | 'thought', id: string): boolean | null {
  const item = driver.view.open[SID]?.items.find((one) => one.kind === kind && one.id.endsWith(id))
  return item && 'streaming' in item ? item.streaming : null
}

const shown = (driver: Driver) =>
  driver.view.open[SID]?.items.map((item) => ('markdown' in item ? item.markdown : item.kind))

describe('the agent moves on', () => {
  test('a tool call it begins ends the text before it', () => {
    const driver = opened()
    driver.line(said('m1', 'Checking the tests.'))
    expect(streamingOf(driver, 'text', 'm1')).toBe(true)
    driver.line(tool('t1', 'in_progress'))
    expect(streamingOf(driver, 'text', 'm1')).toBe(false)
  })

  test('its next message ends the one before, and the new one streams', () => {
    const driver = opened()
    driver.line(said('m1', 'First.'))
    driver.line(said('m2', 'Second.'))
    expect(streamingOf(driver, 'text', 'm1')).toBe(false)
    expect(streamingOf(driver, 'text', 'm2')).toBe(true)
  })

  test('a thought after its text ends the text', () => {
    const driver = opened()
    driver.line(said('m1', 'Done here.'))
    driver.line(thought('m2', 'Now the docs.'))
    expect(streamingOf(driver, 'text', 'm1')).toBe(false)
    expect(streamingOf(driver, 'thought', 'm2')).toBe(true)
  })

  test('a later update of a tool already begun ends nothing', () => {
    const driver = opened()
    driver.line(tool('t1', 'in_progress'))
    driver.line(said('m1', 'While it runs.'))
    driver.line(tool('t1', 'completed'))
    expect(streamingOf(driver, 'text', 'm1')).toBe(true)
  })

  test("a subagent's tool call ends only its own text", () => {
    const driver = opened()
    driver.line(said('m1', 'Parent says.'))
    driver.line(said('m2', 'Subagent says.', SUB))
    driver.line(tool('t2', 'in_progress', SUB))
    expect(streamingOf(driver, 'text', 'm1')).toBe(true)
    expect(streamingOf(driver, 'text', 'm2')).toBe(false)
  })

  test('what it says more in the same message after a tool call stands after it', () => {
    const driver = opened()
    driver.line(said('m1', 'Let me look.'))
    driver.line(tool('t1', 'completed'))
    driver.line(said('m1', 'It is '))
    driver.line(said('m1', 'fine.'))
    driver.line(tool('t2', 'completed'))
    driver.line(said('m1', 'Done.'))
    expect(shown(driver)).toEqual(['Let me look.', 'tool', 'It is fine.', 'tool', 'Done.'])
  })

  test('a thought it goes on with after its answer is kept too', () => {
    const driver = opened()
    driver.line(thought('m1', 'Hm.'))
    driver.line(said('m1', 'Yes.'))
    driver.line(thought('m1', 'Though'))
    expect(shown(driver)).toEqual(['Hm.', 'Yes.', 'Though'])
  })

  test('a message said whole at its end takes the place of its pieces', () => {
    const driver = opened()
    driver.line(said('m1', 'One.'))
    driver.line(tool('t1', 'completed'))
    driver.line(said('m1', 'Two.'))
    const content = [{ type: 'text', text: 'One.Two.' }]
    driver.line(update({ sessionUpdate: 'agent_message', messageId: 'm1', content }))
    expect(shown(driver)).toEqual(['One.Two.', 'tool'])
  })
})
