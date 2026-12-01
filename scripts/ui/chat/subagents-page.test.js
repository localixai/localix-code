//! A subagent on the chat's page: its launch is a row of its own, what it made stays out of the
//! chat's steps, the strip over the composer lists it while it works, and a click opens its work
//! in place of the chat with a trail back (and Escape).
import { expect, test } from 'bun:test'
import { page, ready } from './test-page'

const MARK = 'ai.localix/subagent'

test('a subagent is its own row and strip line, and its work opens in place of the chat', async () => {
  await page(async (view) => {
    const { window, document, flush, update, select, type, key } = view
    await ready(view)
    const input = select('#input')
    type(input, 'Look into the cart')
    key(input, 'Enter')
    await flush()
    update('tool_call_update', { toolCallId: 'launch', kind: 'other', status: 'in_progress', title: 'Agent',
      rawInput: { description: 'Find the cart code' }, _meta: { [MARK]: { launch: { name: 'Explore' } } } })
    update('tool_call_update', { toolCallId: 'inner', kind: 'read', status: 'completed', title: 'Read',
      rawInput: { file_path: '/demo/src/cart.ts' }, _meta: { [MARK]: { parent: 'launch' } } })
    update('agent_message_chunk', { content: { type: 'text', text: 'Found it.' }, _meta: { [MARK]: { parent: 'launch' } } })
    await flush()

    const row = select('#log .sub-row')
    expect(row.querySelector('.what').textContent).toBe('Explore')
    expect(row.querySelector('.about').textContent).toBe('Find the cart code')
    expect(row.textContent).toContain('1 step')
    // The subagent's own read and words are not the chat's.
    expect(document.querySelector('#log .path-chip')).toBeNull()
    expect(document.querySelector('#log').textContent).not.toContain('Found it.')
    expect(select('#surface .sub-dock .sub-name').textContent).toBe('Explore')

    row.click()
    await flush()
    expect(select('.sub-trail .sub-here').textContent).toContain('Explore')
    expect(document.querySelector('#log').textContent).toContain('Found it.')
    expect(select('#log .path-chip').textContent).toBe('src/cart.ts')

    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    expect(document.querySelector('.sub-trail')).toBeNull()
    expect(document.querySelector('#log').textContent).not.toContain('Found it.')

    update('tool_call_update', { toolCallId: 'launch', status: 'completed' })
    await flush()
    expect(document.querySelector('#surface .sub-dock')).toBeNull()
    expect(select('#log .sub-row .tool-mark').classList.contains('done')).toBe(true)
  })
})

test('a subagent ACP says (subagent_update, session_message) is a row where it began, with its task and report', async () => {
  await page(async (view) => {
    const { window, document, flush, update, select, type, key, sent } = view
    await ready(view)
    // Subagents are ACP v2's own updates: the chat speaks v2 and asks for no capability for them.
    expect(sent.find((call) => call.method === 'initialize').params.protocolVersion).toBe(2)
    const input = select('#input')
    type(input, 'Say hi through a subagent')
    key(input, 'Enter')
    await flush()
    update('subagent_update', { sessionId: 'a286', title: 'Say hi', description: 'general-purpose',
      capabilities: { cancel: {} }, state: { state: 'running', background: [] } })
    update('session_message', { messageId: 'm1', senderSessionId: 'main', recipientSessionId: 'a286',
      content: [{ type: 'text', text: 'Run sleep 10, then answer привет.' }] })
    await flush()
    const row = select('#log .sub-row')
    expect(row.querySelector('.what').textContent).toBe('Say hi')
    expect(row.querySelector('.about').textContent).toBe('Run sleep 10, then answer привет.')
    expect(select('#surface .sub-dock .sub-name').textContent).toBe('Say hi')

    // Its own session's steps, passed on under its id, are its own, not the chat's.
    update('tool_call_update', { toolCallId: 's1', title: 'sleep 10', kind: 'execute', status: 'in_progress' }, 'a286')
    await flush()
    // (Its row says what it was asked, which names the command; no step of the chat does.)
    expect([...document.querySelectorAll('#log :is(.tool-line,.tool-face)')]
      .some((step) => step.textContent.includes('sleep 10'))).toBe(false)
    // Its Stop asks the daemon to stop its work, under its own session id.
    select('#surface .sub-dock .sub-stop').click()
    await flush()
    expect(sent.filter((call) => call.method === 'session/cancel').map((call) => call.params.sessionId)).toEqual(['a286'])
    // The chat's turn ends while it still works: it stays in the composer.
    view.finish('end_turn')
    await flush()
    expect(select('#surface .sub-dock .sub-name').textContent).toBe('Say hi')
    update('session_message', { messageId: 'm2', senderSessionId: 'a286', recipientSessionId: 'main',
      content: [{ type: 'text', text: 'привет' }] })
    update('subagent_update', { sessionId: 'a286', state: { state: 'idle', stopReason: 'end_turn', background: [] } })
    await flush()
    expect(document.querySelector('#surface .sub-dock')).toBeNull()
    expect(select('#log .sub-row .tool-mark').classList.contains('done')).toBe(true)
    // Its report is its own: no answer of the chat says it (its row's task names the word).
    expect([...document.querySelectorAll('#log .say')].some((say) => say.textContent.includes('привет'))).toBe(false)

    select('#log .sub-row').click()
    await flush()
    expect(document.querySelector('#log').textContent).toContain('привет')
    expect(document.querySelector('#log').textContent).toContain('sleep 10')
  })
})

test('a reply the agent writes on its own (a background subagent came back) settles when its turn ends', async () => {
  await page(async (view) => {
    const { window, flush, update, select, type, key, reply } = view
    await ready(view)
    const input = select('#input')
    type(input, 'Start it in the background')
    key(input, 'Enter')
    await flush()
    view.finish('end_turn')
    await flush()
    update('agent_message_chunk', { content: { type: 'text', text: 'It answered: hi' } })
    await flush()
    expect(select('#log .say .flowdown').hasAttribute('data-caret')).toBe(true)
    const session = 'fresh'
    view.note('_ai.localix/sessions/changed', { op: 'updated', sessionId: session,
      session: { sessionId: session, cwd: '/demo', updatedAt: '2026-11-30T20:26:43.664Z',
        _meta: { 'ai.localix/turn': { state: 'idle' } } } })
    await flush()
    // The caret of a streaming answer is gone: the answer is settled.
    expect(select('#log .say .flowdown').hasAttribute('data-caret')).toBe(false)
  })
})
