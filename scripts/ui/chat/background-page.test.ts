//! The session's background work over the composer: a subagent done with its turn whose own
//! command runs on stays a line, the session's own commands left running come and go with the
//! state localixd tells, and a line opens what it is.
import { expect, test } from 'bun:test'
import { page, ready } from './test-page'
import { one } from '../test-page'

const lines = (document: Document) => [...document.querySelectorAll('#surface .sub-dock .sub-name')].map((name) => name.textContent)

test('a subagent whose own command runs on stays over the composer until the command ends', async () => {
  await page(async (view) => {
    const { window, document, flush, update, reply, select, type, key } = view
    await ready(view)
    type(select('#input'), 'Wait in the background')
    key(select('#input'), 'Enter')
    await flush()
    update('subagent_update', { sessionId: 'sub', title: 'Wait 25s and say hi', description: 'general-purpose',
      capabilities: { cancel: {} }, state: { state: 'running', background: [] } })
    view.finish('end_turn')
    await flush()
    expect(lines(document)).toEqual(['Wait 25s and say hi'])

    // Its own command, left running as its turn ends: the subagent is still at work.
    update('tool_call_update', { toolCallId: 'sleep', kind: 'execute', status: 'completed', title: 'sleep 25',
      rawInput: { command: 'sleep 25' } }, 'sub')
    update('subagent_update', { sessionId: 'sub', state: { state: 'idle', stopReason: 'end_turn',
      background: [{ type: 'terminal', terminalId: 'sleep' }] } })
    await flush()
    expect(lines(document)).toEqual(['Wait 25s and say hi'])
    expect(select('#surface .sub-dock .sub-meta').textContent).toBe('1 command')

    // What it says once its command ends is written whole, and its turn's end leaves no line being written.
    update('agent_message_chunk', { content: { type: 'text', text: 'The wait finished.' } }, 'sub')
    update('subagent_update', { sessionId: 'sub', state: { state: 'idle', stopReason: 'end_turn', background: [] } })
    await flush()
    expect(document.querySelector('#surface .sub-dock')).toBeNull()
    select('#log .sub-row').click()
    await flush()
    expect(one(document, '#log').textContent).toContain('The wait finished.')
    expect(document.querySelector('#log .fd-caret, #log [data-caret]')).toBeNull()
  })
})

test('the session\'s own command left running is a line until the state says it ended', async () => {
  await page(async (view) => {
    const { window, document, flush, update, reply, select, type, key } = view
    await ready(view)
    type(select('#input'), 'Start the dev server')
    key(select('#input'), 'Enter')
    await flush()
    update('tool_call_update', { toolCallId: 'dev', kind: 'execute', status: 'completed', title: 'Start the dev server',
      rawInput: { command: 'bun run dev' } })
    view.finish('end_turn')
    update('state_update', { state: 'idle', background: [{ type: 'terminal', terminalId: 'dev' }] })
    await flush()
    expect(lines(document)).toEqual(['Start the dev server'])
    expect(select('#surface .sub-dock .text[data-code]').textContent).toBe('bun run dev')

    // A click opens the Activity of the chain the command is in.
    select('#surface .sub-dock .sub-line').click()
    await flush()
    expect(document.querySelector('.chain-steps')).not.toBeNull()

    update('state_update', { state: 'idle', background: [] })
    await flush()
    expect(document.querySelector('#surface .sub-dock')).toBeNull()
  })
})

test('a turn localixd says is over leaves no line being written, the chat\'s or a subagent\'s', async () => {
  await page(async (view) => {
    const { window, document, flush, update, select } = view
    await ready(view)
    update('subagent_update', { sessionId: 'sub', title: 'Wait', state: { state: 'running', background: [] } })
    update('agent_message_chunk', { content: { type: 'text', text: 'The wait finished.' } }, 'sub')
    update('agent_message_chunk', { content: { type: 'text', text: 'Started on its own.' } })
    await flush()
    expect(document.querySelector('#log .fd-caret, #log [data-caret]')).not.toBeNull()
    const state = (sessionId: string) => update('state_update', { state: 'idle', background: [] }, sessionId)
    state('fresh')
    await flush()
    expect(document.querySelector('#log .fd-caret, #log [data-caret]')).toBeNull()
    state('sub')
    select('#log .sub-row').click()
    await flush()
    expect(one(document, '#log').textContent).toContain('The wait finished.')
    expect(document.querySelector('#log .fd-caret, #log [data-caret]')).toBeNull()
  })
})
