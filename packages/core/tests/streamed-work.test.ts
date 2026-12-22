/**
 * A streamed word costs the session's work nothing: a pure append of text, with the cursor every
 * live update carries, leaves the work as it was (`refreshWork` has nothing to do) and still keeps
 * its cursor, so a chat with many subagents is not read whole for each chunk. An update that can
 * change the work asks for it again.
 */
import type { UpdateSessionNotification } from '@localix-ai/localixd-sdk'
import { expect, test } from 'bun:test'

import { onSessionUpdate } from '../src/fold.ts'
import type { Tx } from '../src/tx.ts'
import { begin } from '../src/tx.ts'
import { Driver, SID } from './support/driver.ts'
import { pageResult, update } from './support/fixtures.ts'

const at = (cursor: string) => ({ 'ai.localix/cursor': cursor })

const chunk = (text: string, cursor: string) =>
  update(
    { sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text } },
    at(cursor),
  )

/** A chunk of text the running subagent streams. */
const words = (text: string, cursor: string) =>
  update(
    {
      sessionUpdate: 'agent_message_chunk',
      messageId: 'm2',
      content: { type: 'text', text },
      _meta: { 'ai.localix/subagent': { parent: 'task' } },
    },
    at(cursor),
  )

const launch = update(
  {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'task',
    title: 'Explore',
    status: 'in_progress',
    _meta: { 'ai.localix/subagent': { launch: { name: 'explore' }, background: true } },
  },
  at('run00001:1'),
)

/** A chat with a subagent running and an answer begun. */
function streaming(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', pageResult([]))
  driver.line(launch)
  driver.line(chunk('One', 'run00001:2'))
  return driver
}

/** `line` folded alone into the driver's state: the step before its work is refreshed. */
function folded(driver: Driver, line: string): Tx {
  const tx = begin(driver.state, driver.now)
  onSessionUpdate(tx, (JSON.parse(line) as { params: UpdateSessionNotification }).params)
  return tx
}

test('a chunk with its cursor leaves the work alone, and its cursor is kept', () => {
  const driver = streaming()
  const tx = folded(driver, chunk(' two', 'run00001:3'))
  expect(tx.ops).toMatchObject([{ op: 'item.append', text: ' two' }])
  expect(tx.workDirty).toBe(false)
  expect(tx.state.live[SID]?.cursor).toBe('run00001:3')
})

test('a chunk a subagent streams leaves the work alone too', () => {
  const driver = streaming()
  driver.line(words('Found', 'run00001:3'))
  const tx = folded(driver, words(' it', 'run00001:4'))
  expect(tx.ops).toMatchObject([{ op: 'item.append', text: ' it' }])
  expect(tx.workDirty).toBe(false)
  expect(tx.state.live[SID]?.marks).toBe(driver.state.live[SID]?.marks)
})

test('an update that can change the work asks for it, its cursor kept too', () => {
  const driver = streaming()
  const done = { sessionUpdate: 'tool_call_update', toolCallId: 'task', status: 'completed' }
  const tx = folded(driver, update(done, at('run00001:3')))
  expect(tx.workDirty).toBe(true)
  expect(tx.state.live[SID]?.cursor).toBe('run00001:3')
  driver.line(update(done, at('run00001:3')))
  expect(driver.view.open[SID]?.subagents).toMatchObject([{ id: 'task', phase: 'done' }])
})
