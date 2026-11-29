//! The chat's visible state follows the daemon, including reconnect and streamed turns.
import { expect, test } from 'bun:test'
import { createChat } from './session'

function harness() {
  const sent = []
  const chat = createChat({ send: (value) => sent.push(value) })
  const reply = async (method, result) => {
    const request = sent.findLast((m) => m.method === method)
    expect(request).toBeDefined()
    chat.frame('recv', { id: request.id, result })
    await Promise.resolve()
  }
  const start = async () => {
    chat.frame('begun', { folder: '/project', version: 'test' })
    await reply('initialize', {})
    await reply('session/new', { sessionId: 'first' })
  }
  const update = (update, sessionId = 'first') =>
    chat.frame('recv', { method: 'session/update', params: { sessionId, update } })
  return { sent, chat, reply, start, update }
}

test('a turn keeps keyed transcript entries and sends selected files only once', async () => {
  const { sent, chat, reply, start, update } = harness()
  await start()
  chat.remember('read#me.md')
  const turn = chat.prompt('Read @read#me.md @read#me.md @unknown')
  expect(sent.at(-1).params.prompt.slice(1)).toEqual([
    { type: 'resource_link', uri: 'file:///project/read%23me.md', name: 'read#me.md' },
  ])
  const chunk = (text, session) => update({
    sessionUpdate: 'agent_message_chunk', content: { type: 'text', text },
  }, session)
  chunk('ignored', 'other')
  chunk('Hel')
  const first = chat.snapshot().entries[1]
  chunk('lo')
  update({ sessionUpdate: 'tool_call', toolCallId: 'tool', status: 'pending' })
  update({ sessionUpdate: 'tool_call_update', toolCallId: 'tool', status: 'completed' })
  await reply('session/prompt', { stopReason: 'end_turn', usage: { totalTokens: 2 } })
  await turn
  const state = chat.snapshot()
  expect(state.entries).toMatchObject([{ kind: 'turn' }, { id: first.id, text: 'Hello', live: false },
    { kind: 'tool', tool: { status: 'completed' } }])
  expect(first.text).toBe('Hel')
  expect(state.totals.totalTokens).toBe(2)
  expect(state.busy).toBe(false)
})

test('stop cancels permission requests once and leaves the turn until the reply', async () => {
  const { sent, chat, reply, start } = harness()
  await start()
  const turn = chat.prompt('go')
  chat.frame('recv', { id: 98, method: 'session/request_permission', params: { sessionId: 'first' } })
  expect(chat.snapshot().asks.length).toBe(1)
  chat.stop()
  expect(chat.snapshot().busy).toBe(true)
  expect(chat.snapshot().asks).toEqual([])
  expect(sent.slice(-2)).toMatchObject([
    { method: 'session/cancel' },
    { id: 98, result: { outcome: { outcome: 'cancelled' } } },
  ])
  await reply('session/prompt', { stopReason: 'cancelled' })
  await turn
  expect(chat.snapshot().entries.at(-1).label).toBe('Stopped')
})

test('an old request cannot change a new connection', async () => {
  const { chat, reply, start } = harness()
  await start()
  const turn = chat.prompt('running')
  chat.frame('closed')
  await start()
  await turn
  expect(chat.snapshot()).toMatchObject({ linked: true, status: null, entries: [], busy: false })
  await reply('session/list', { sessions: [{ sessionId: 'saved' }] })
  expect(chat.snapshot().sessions).toEqual([{ sessionId: 'saved' }])
})
