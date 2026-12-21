/**
 * What the agent says when a thought and an answer share a wire `messageId`: each keeps its own
 * kind and item so an answer never appends inside a thought (or overwrites it), whether sent as
 * chunks, whole messages, or from a subagent.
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

const chunk = (kind: 'agent_thought_chunk' | 'agent_message_chunk', id: string, text: string) =>
  update({ sessionUpdate: kind, messageId: id, content: { type: 'text', text } })

const whole = (kind: 'agent_thought' | 'agent_message', id: string, text: string) =>
  update({ sessionUpdate: kind, messageId: id, content: [{ type: 'text', text }] })

describe('fold text', () => {
  test('thought and answer chunks with the same messageId stay separate items', () => {
    const driver = opened()
    driver.line(chunk('agent_thought_chunk', 'm1', 'Checking the repo.'))
    driver.line(chunk('agent_message_chunk', 'm1', 'Here is the overview.'))
    const items = driver.view.open[SID]?.items ?? []
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      kind: 'thought',
      markdown: 'Checking the repo.',
      streaming: false,
    })
    expect(items[1]).toMatchObject({
      kind: 'text',
      markdown: 'Here is the overview.',
      streaming: true,
    })
  })

  test('whole thought and whole answer with the same messageId stay separate items', () => {
    const driver = opened()
    driver.line(whole('agent_thought', 'm2', 'Planning reply.'))
    driver.line(whole('agent_message', 'm2', 'Final reply.'))
    const items = driver.view.open[SID]?.items ?? []
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      kind: 'thought',
      markdown: 'Planning reply.',
      streaming: false,
    })
    expect(items[1]).toMatchObject({ kind: 'text', markdown: 'Final reply.', streaming: false })
  })

  test('subagent thought and answer chunks with the same messageId stay separate', () => {
    const driver = opened()
    const sub = { 'ai.localix/subagent': { parent: 'call-9' } }
    driver.line(
      update({
        sessionUpdate: 'agent_thought_chunk',
        messageId: 'm3',
        content: { type: 'text', text: 'Subagent reasoning.' },
        _meta: sub,
      }),
    )
    driver.line(
      update({
        sessionUpdate: 'agent_message_chunk',
        messageId: 'm3',
        content: { type: 'text', text: 'Subagent answer.' },
        _meta: sub,
      }),
    )
    const items = driver.view.open[SID]?.items ?? []
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ kind: 'thought', subagent: 'call-9', streaming: false })
    expect(items[1]).toMatchObject({ kind: 'text', subagent: 'call-9', streaming: true })
  })

  test('a late thought chunk after the thought closed does not append into the closed thought', () => {
    const driver = opened()
    driver.line(chunk('agent_thought_chunk', 'm4', 'First thought.'))
    driver.line(chunk('agent_message_chunk', 'm4', 'Answer.'))
    driver.line(chunk('agent_thought_chunk', 'm4', ' Late tail.'))
    const thought = driver.view.open[SID]?.items.find((item) => item.kind === 'thought')
    expect(thought && 'markdown' in thought ? thought.markdown : null).toBe('First thought.')
  })
})

/** A message said with no content: a harness's replay says each so, its text in chunks after. */
const announced = (kind: 'agent_message' | 'agent_thought', id: string) =>
  update({ sessionUpdate: kind, messageId: id, content: [] })

describe('a message announced empty', () => {
  test('takes the chunks that follow it, live and in a page', () => {
    const live = opened()
    live.line(announced('agent_message', 'm5'))
    live.line(chunk('agent_message_chunk', 'm5', 'Hel'))
    live.line(chunk('agent_message_chunk', 'm5', 'lo.'))
    expect(live.view.open[SID]?.items).toMatchObject([{ kind: 'text', markdown: 'Hello.' }])
    const paged = new Driver().ready()
    paged.intent({ type: 'session.open', id: SID })
    paged.answer(
      'session/resume',
      pageResult([
        announced('agent_thought', 'm6'),
        chunk('agent_thought_chunk', 'm6', 'Looking.'),
        announced('agent_message', 'm6'),
        chunk('agent_message_chunk', 'm6', 'Done.'),
      ]),
    )
    expect(paged.view.open[SID]?.items).toMatchObject([
      { kind: 'thought', markdown: 'Looking.', streaming: false },
      { kind: 'text', markdown: 'Done.', streaming: false },
    ])
  })
})
